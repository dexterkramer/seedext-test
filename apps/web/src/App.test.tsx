// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';
import { App } from './App';
import { useViewer } from './viewer';

vi.hoisted(() => {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en-GB', 'fr']);
});

const directory = [
  { id: '00000000-0000-4000-8000-000000000101', name: 'Alice' },
  { id: '00000000-0000-4000-8000-000000000102', name: 'Bob' },
];
const summary = {
  id: '00000000-0000-4000-8000-000000000001',
  title: 'Réunion privée',
  startedAt: '2026-10-01T10:00:00Z',
};
const other = { ...summary, id: '00000000-0000-4000-8000-000000000002', title: 'Autre réunion' };
const detail = {
  ...summary,
  access: 'owner',
  extractionMode: 'simulated',
  durationMinutes: 10,
  language: 'fr',
  source: 'IMPORT',
  results: [],
};

function mount(reply: (path: string, viewer: string | null, signal: AbortSignal) => unknown) {
  const paths: string[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const path = new URL(url, location.href).pathname.split('/').pop()!;
    const viewer = new Headers(init.headers).get('x-demo-user-id');
    paths.push(path);
    const data = path === 'demo.listUsers' ? directory : await reply(path, viewer, init.signal!);
    return Response.json({ result: { data } });
  });
  render(
    <MemoryRouter>
      <App />
    </MemoryRouter>,
  );
  return paths;
}
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  useViewer.setState({ id: undefined });
  sessionStorage.clear();
});

test('renders the Seedext workspace, handles an empty list and keeps navigation scoped', async () => {
  mount((path) => (path === 'meetings.list' ? [] : null));
  expect(screen.getByText('Seedext')).toBeTruthy();
  expect(await screen.findByText('No meetings available.')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Start extraction' })).toBeNull();
});

test('switch aborts the old transcript and clears private content even on a late response', async () => {
  let finish!: (data: unknown) => void;
  let pending: AbortSignal | undefined;
  const paths = mount((path, id, signal) => {
    if (path === 'meetings.list')
      return id === '00000000-0000-4000-8000-000000000101' ? [summary] : [other];
    if (path === 'meetings.get')
      return id === '00000000-0000-4000-8000-000000000101'
        ? detail
        : { ...other, access: 'shared', results: [] };
    if (path === 'meetings.transcript') {
      pending = signal;
      return new Promise((resolve) => {
        finish = resolve;
      });
    }
    return null;
  });
  await screen.findByRole('button', { name: 'Start extraction' });
  expect(screen.getByText('Actions and decisions')).toBeTruthy();
  expect(pending?.aborted).toBe(false);
  fireEvent.change(screen.getByLabelText('Demo user'), {
    target: { value: '00000000-0000-4000-8000-000000000102' },
  });
  await screen.findByText('Read-only');
  expect(pending?.aborted).toBe(true);
  await act(async () => {
    finish({ segments: [{ id: 's1', speaker: 'Private', text: 'Sensitive', start: 0 }] });
  });
  expect(screen.queryByText('Sensitive')).toBeNull();
  expect(screen.queryByText('Owner')).toBeNull();
  expect(screen.queryAllByText(summary.title)).toHaveLength(0);
  expect(paths.filter((path) => path === 'extraction.status')).toHaveLength(1);
  expect(paths.filter((path) => path === 'meetings.transcript')).toHaveLength(1);
  expect(Object.values(sessionStorage)).toEqual(['00000000-0000-4000-8000-000000000102']);
});

test('shows the live warning and loads provider totals on demand without double-counting cache', async () => {
  const paths = mount((path) => {
    if (path === 'meetings.list') return [summary];
    if (path === 'meetings.get') return { ...detail, extractionMode: 'llm' };
    if (path === 'meetings.transcript') return { segments: [] };
    if (path === 'extraction.status')
      return { state: 'COMPLETED', runId: '00000000-0000-4000-8000-000000000033', generation: 1 };
    if (path === 'extraction.details')
      return {
        mode: 'llm',
        models: ['gpt-4.1-mini'],
        durationMs: 1200,
        chunks: 1,
        actions: 0,
        decisions: 0,
        usage: {
          calls: 2,
          retries: 1,
          cacheHits: 0,
          unsettled: 1,
          inputTokens: 200,
          outputTokens: 22,
          cachedInputTokens: 30,
          incomplete: true,
        },
      };
    return null;
  });
  const toggle = await screen.findByText('Extraction details');
  expect(screen.getByText(/Charges may apply/)).toBeTruthy();
  expect(paths).not.toContain('extraction.details');
  fireEvent.click(toggle);
  await screen.findByText('gpt-4.1-mini');
  expect(screen.getByText('Total tokens').nextElementSibling?.textContent).toBe('222');
  expect(screen.getByText(/Totals may be incomplete/)).toBeTruthy();
  expect(screen.queryByText(/No billable usage/)).toBeNull();
});

test('provider quota explains recovery and waits for manual retry', async () => {
  const paths = mount((path) => {
    if (path === 'meetings.list') return [summary];
    if (path === 'meetings.get') return detail;
    if (path === 'meetings.transcript') return { segments: [] };
    if (path === 'extraction.status')
      return { state: 'FAILED', errorCode: 'PROVIDER_QUOTA_EXHAUSTED' };
    if (path === 'extraction.retry') return { state: 'PENDING' };
    throw new Error('Unexpected request');
  });
  await screen.findByText(/provider quota is exhausted.*balance and spending limits/);
  expect(paths).not.toContain('extraction.retry');
  fireEvent.click(screen.getByRole('button', { name: 'Retry extraction' }));
  await screen.findByText('Extraction queued');
  expect(paths.filter((path) => path === 'extraction.retry')).toHaveLength(1);
});

test('exhausted extraction budget is terminal and offers no ineffective retry', async () => {
  mount((path) => {
    if (path === 'meetings.list') return [summary];
    if (path === 'meetings.get') return detail;
    if (path === 'meetings.transcript') return { segments: [] };
    if (path === 'extraction.status') return { state: 'FAILED', errorCode: 'BUDGET_EXHAUSTED' };
    throw new Error('Unexpected request');
  });
  expect((await screen.findByRole('alert')).textContent).toContain('budget was exhausted');
  expect(screen.queryByRole('button', { name: /extraction/i })).toBeNull();
});

test('shows a recoverable error without leaking transport details', async () => {
  let offline = true;
  mount(() => {
    if (offline) throw new Error('private-canary');
    return [];
  });
  await screen.findByRole('alert');
  expect(document.body.textContent).not.toContain('private-canary');
  offline = false;
  fireEvent.click(screen.getAllByRole('button', { name: 'Try again' })[0]!);
  await screen.findByText('No meetings available.');
});

test('validates external assignments and clears private forms on a viewer change', async () => {
  const paths = mount((path, id) => {
    if (path === 'meetings.list') return [summary];
    if (path === 'meetings.get')
      return id === '00000000-0000-4000-8000-000000000101'
        ? {
            ...detail,
            results: [
              {
                kind: 'ACTION',
                id: 'a',
                title: 'Check delivery',
                description: null,
                actionStatus: 'OPEN',
                reviewState: 'DRAFT',
                version: 1,
                dueDate: null,
                assignee: { label: 'Supplier' },
                creation: 'EXTRACTION',
                sourceSegmentIds: [],
              },
            ],
          }
        : { ...summary, access: 'shared', results: [] };
    if (path === 'meetings.colleagues') return [];
    if (path === 'meetings.transcript') return { segments: [] };
    return null;
  });
  await screen.findByText(/Supplier \(External or unresolved\)/);
  fireEvent.click(screen.getByText('Edit'));
  fireEvent.change(await screen.findByLabelText('Name or label'), { target: { value: '   ' } });
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Private correction' } });
  fireEvent.click(screen.getByText('Save changes'));
  await screen.findByRole('alert');
  expect(paths).not.toContain('items.update');
  fireEvent.change(screen.getByLabelText('Demo user'), {
    target: { value: '00000000-0000-4000-8000-000000000102' },
  });
  await screen.findByText('Read-only');
  expect(screen.queryByDisplayValue('Private correction')).toBeNull();
  expect(screen.queryByText('Activity')).toBeNull();
  expect(screen.queryByText('Share')).toBeNull();
  expect(paths.filter((path) => path === 'meetings.colleagues')).toHaveLength(1);
  fireEvent.change(screen.getByLabelText('Demo user'), {
    target: { value: '00000000-0000-4000-8000-000000000101' },
  });
  fireEvent.click(await screen.findByText('Edit'));
  expect((await screen.findByLabelText<HTMLInputElement>('Title')).value).toBe('Check delivery');
});

test('switching identities cancels pending search terms before dispatch', async () => {
  const paths = mount((path) => (path === 'meetings.list' ? [] : { rows: [], total: 0 }));
  fireEvent.click(await screen.findByRole('link', { name: 'Search' }));
  await screen.findByText('No matches');
  vi.useFakeTimers();
  try {
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'confidential' } });
    fireEvent.change(screen.getByLabelText('Demo user'), {
      target: { value: '00000000-0000-4000-8000-000000000102' },
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(paths.filter((path) => path === 'search.items')).toHaveLength(1);
    expect(screen.queryByRole('searchbox')).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

test('manual draft survives a failed save and clears when switching to a shared viewer', async () => {
  const paths = mount((path, id) => {
    if (path === 'meetings.list') return [summary];
    if (path === 'meetings.get')
      return id === '00000000-0000-4000-8000-000000000101'
        ? detail
        : { ...summary, access: 'shared', results: [] };
    if (path === 'meetings.transcript') return { segments: [] };
    if (path === 'items.create') throw new Error('private-canary');
    return null;
  });
  fireEvent.click(await screen.findByText('Add decision'));
  fireEvent.click(screen.getByText('Save draft'));
  await screen.findByRole('alert');
  expect(paths).not.toContain('items.create');
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Private note' } });
  fireEvent.click(screen.getByText('Save draft'));
  await screen.findByText(/Unable to save/);
  expect(screen.getByDisplayValue('Private note')).toBeTruthy();
  expect(document.body.textContent).not.toContain('private-canary');
  fireEvent.change(screen.getByLabelText('Demo user'), {
    target: { value: '00000000-0000-4000-8000-000000000102' },
  });
  await screen.findByText('Read-only');
  expect(screen.queryByDisplayValue('Private note')).toBeNull();
  expect(screen.queryByText('Add decision')).toBeNull();
});
