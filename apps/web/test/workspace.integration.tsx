import {
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, inject, test, vi } from 'vitest';
import { App } from '../src/App';

vi.hoisted(() => {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['fr-CA', 'en']);
});

// Do not dump private transcript markup on assertion failures.
configure({
  asyncUtilTimeout: 5000,
  getElementError: (message) => new Error(message ?? 'Missing element'),
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test('live viewer navigation, failure, explicit retry, reload and recipient isolation', async () => {
  const ids = inject('ids');
  const realFetch = globalThis.fetch;
  const requests: string[] = [];
  // Supply the browser origin for Node fetch. All tRPC responses come from the real API.
  vi.stubGlobal('fetch', (path: string, init: RequestInit) => {
    const url = new URL(path, inject('apiBase'));
    requests.push(url.pathname);
    return realFetch(url, init);
  });
  const open = () =>
    render(
      <MemoryRouter initialEntries={['/reunions/' + ids.week]}>
        <App />
      </MemoryRouter>,
    );
  const select = (id: string) =>
    fireEvent.change(screen.getByLabelText('Utilisateur de démonstration'), {
      target: { value: id },
    });
  const first = open();
  await screen.findByText('Lecture seule');
  expect(screen.queryByText('Transcription')).toBeNull();
  expect(requests).not.toContain('/trpc/extraction.status');
  expect(screen.queryByText('Simulateur')).toBeNull();
  select(ids.owner);
  const weekOne = () => screen.findByRole('link', { name: /semaine 1/i });
  fireEvent.click(await weekOne());
  fireEvent.click(await screen.findByRole('button', { name: 'Lancer l’extraction' }));
  await screen.findByRole('progressbar');
  fireEvent.click(screen.getByRole('link', { name: /semaine 2/i }));
  await screen.findByRole('heading', { name: /semaine 2/i });
  fireEvent.click(await weekOne());
  await screen.findByRole('heading', { name: /semaine 1/i });
  const retry = await screen.findByRole(
    'button',
    { name: 'Relancer l’extraction' },
    { timeout: 20000 },
  );
  expect(screen.getByText('Échec de l’extraction')).toBeTruthy();
  fireEvent.click(retry);
  await screen.findByRole('progressbar');
  first.unmount();
  open();
  await screen.findByText('Extraction terminée', {}, { timeout: 20000 });
  await waitFor(() => expect(screen.getAllByText(/Brouillon/)).toHaveLength(2));
  expect(screen.getByText('Simulateur')).toBeTruthy();
  expect(requests).not.toContain('/trpc/extraction.details');
  fireEvent.click(screen.getByText('Détails de l’extraction'));
  await screen.findByText('Tentatives simulées');
  expect(screen.getByText('Total des tokens')).toBeTruthy();
  expect(screen.getByText(/Aucune consommation facturée/)).toBeTruthy();
  const decision = within(screen.getByText('Décision').closest('section')!);
  fireEvent.click(decision.getByRole('button', { name: 'Modifier' }));
  expect(decision.queryByLabelText('Responsable')).toBeNull();
  fireEvent.change(decision.getByLabelText('Titre'), { target: { value: 'Choix à revoir' } });
  fireEvent.click(decision.getByRole('button', { name: 'Enregistrer' }));
  await decision.findByRole('heading', { name: 'Choix à revoir' });
  fireEvent.click(decision.getByRole('button', { name: 'Rejeter' }));
  await decision.findByText(/Rejeté/);
  fireEvent.click(screen.getAllByText('Ajouter une décision')[0]!);
  fireEvent.change(screen.getByLabelText('Titre'), { target: { value: 'Choix ajouté' } });
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer le brouillon' }));
  await screen.findByRole('heading', { name: 'Choix ajouté' });
  expect(screen.getByText(/Ajout manuel/)).toBeTruthy();
  expect(requests.filter((path) => path === '/trpc/items.create')).toHaveLength(1);
  expect(requests.filter((path) => path === '/trpc/extraction.request')).toHaveLength(1);
  expect(requests.filter((path) => path === '/trpc/extraction.retry')).toHaveLength(1);
  select(ids.recipient);
  fireEvent.click(await screen.findByRole('link', { name: 'Rechercher' }));
  fireEvent.change(screen.getByLabelText('Rechercher dans'), { target: { value: 'transcripts' } });
  await waitFor(() =>
    expect(
      screen.getByLabelText('Réunion').querySelector('[value="' + ids.bilingual + '"]'),
    ).toBeTruthy(),
  );
  fireEvent.change(screen.getByLabelText('Réunion'), { target: { value: ids.bilingual } });
  for (const word of ['the', 'nous']) {
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: word } });
    await waitFor(
      () =>
        expect(
          [...document.querySelectorAll('mark')].some(
            (mark) => mark.textContent?.toLowerCase() === word,
          ),
        ).toBe(true),
      { timeout: 4000 },
    );
  }
  select(ids.foreign);
  await waitFor(() => expect(screen.queryByRole('link', { name: /semaine 1/i })).toBeNull());
  expect(screen.queryByText(/Brouillon/)).toBeNull();
  expect(await screen.findByRole('link', { name: /comité de pilotage/i })).toBeTruthy();
});
