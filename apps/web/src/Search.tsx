import { useContext, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import debounce from 'lodash-es/debounce.js';
import { itemSearch, transcriptSearch } from '@seedext/contracts';
import type { z } from 'zod';
import { cancellable, useTRPC } from './api';
import { DirectoryContext } from './Collaboration';
import { LoadError, Skeleton } from './components/ui';
import { language, t } from './i18n';

const labels = t.search;
const numbers = new Intl.NumberFormat(language);

export function SearchPage() {
  const api = useTRPC();
  const users = useContext(DirectoryContext);
  const list = useQuery(api.meetings.list.queryOptions(undefined, cancellable));
  const [params, setParams] = useSearchParams();
  const transcripts = params.get('target') === 'transcripts';
  const { register, watch } = useForm({ defaultValues: { query: '' } });
  const term = watch('query').trim();
  const [query, setQuery] = useState('');
  const [offset, setOffset] = useState(0);
  const delayed = useMemo(() => debounce(setQuery, 300), []);
  useEffect(() => {
    delayed(term);
    return () => delayed.cancel();
  }, [term, delayed]);

  function change(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key === 'target')
      for (const filter of ['kind', 'reviewState', 'actionStatus', 'assigneeId'])
        next.delete(filter);
    setOffset(0);
    setParams(next, { replace: true });
  }
  function select(key: string, label: string, options: Record<string, string>, all = true) {
    return (
      <label className="grid gap-1">
        {label}
        <select
          className="field w-full"
          value={params.get(key) ?? (all ? '' : 'items')}
          onChange={(e) => change(key, e.target.value)}
        >
          {all && <option value="">{labels.all}</option>}
          {Object.entries(options).map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </label>
    );
  }
  const { target, ...filters } = Object.fromEntries(params);
  const input = { ...filters, query: query || undefined, offset };
  const parsed = transcripts ? transcriptSearch.safeParse(input) : itemSearch.safeParse(input);
  return (
    <main className="mx-auto max-w-4xl space-y-5 p-5 sm:p-9">
      <Link className="text-button" to="/">
        {t.meetings.back}
      </Link>
      <h1 className="text-2xl font-semibold">{labels.heading}</h1>
      <section className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-5 text-sm sm:grid-cols-2 lg:grid-cols-3">
        {select(
          'target',
          labels.target,
          { items: labels.items, transcripts: t.transcript.heading },
          false,
        )}
        <label className="grid gap-1 sm:col-span-2">
          {labels.terms}
          <input
            type="search"
            autoComplete="off"
            maxLength={120}
            className="field w-full"
            placeholder={transcripts ? labels.prompt : labels.hint}
            {...register('query', { onChange: () => setOffset(0) })}
          />
        </label>
        {select(
          'meetingId',
          labels.meeting,
          Object.fromEntries((list.data ?? []).map((m) => [m.id, m.title])),
        )}
        {(['from', 'to'] as const).map((key) => (
          <label key={key} className="grid gap-1">
            {labels[key]}
            <input
              className="field w-full"
              type="date"
              value={params.get(key) ?? ''}
              onChange={(e) => change(key, e.target.value)}
            />
          </label>
        ))}
        {!transcripts && (
          <>
            {select('kind', labels.kind, {
              ACTION: t.results.action,
              DECISION: t.results.decision,
            })}
            {select('reviewState', labels.review, t.review)}
            {select('actionStatus', labels.status, { OPEN: t.work.open, DONE: t.results.done })}
            {select(
              'assigneeId',
              t.work.assignee,
              Object.fromEntries(users.map((user) => [user.id, user.name])),
            )}
          </>
        )}
      </section>
      {list.isError && <LoadError label={t.meetings.listError} retry={list.refetch} />}
      {term !== query ? (
        <Skeleton />
      ) : target === 'transcripts' && !query ? (
        <p>{labels.prompt}</p>
      ) : !parsed.success ? (
        <p role="alert">{labels.invalid}</p>
      ) : (
        <Results transcripts={transcripts} input={parsed.data} move={setOffset} />
      )}
    </main>
  );
}

function Results({
  transcripts,
  input,
  move,
}: {
  transcripts: boolean;
  input: z.output<typeof itemSearch>;
  move: (offset: number) => void;
}) {
  const api = useTRPC();
  const items = useQuery(
    api.search.items.queryOptions(input, { ...cancellable, enabled: !transcripts }),
  );
  const segments = useQuery(
    api.search.transcripts.queryOptions(
      { ...input, query: input.query ?? '' },
      { ...cancellable, enabled: transcripts },
    ),
  );
  const result = transcripts ? segments : items;
  if (result.isError) return <LoadError label={labels.error} retry={result.refetch} />;
  if (!result.data) return <Skeleton />;
  const { rows, total } = result.data;
  const { offset, limit } = input;
  return (
    <section aria-live="polite" className="space-y-3">
      <p className="text-sm text-muted">
        {total ? labels.total + ' · ' + numbers.format(total) : labels.empty}
      </p>
      {rows.map((row) => (
        <Link
          className="block rounded-xl border border-slate-200 bg-white p-4 wrap-anywhere hover:border-indigo-400"
          key={row.meetingId + row.id}
          to={'/reunions/' + row.meetingId}
        >
          <p className="text-xs text-muted">{row.meetingTitle}</p>
          <h2 className="my-1 font-semibold">{'speaker' in row ? row.speaker : row.title}</h2>
          <p className="text-sm">
            {row.excerpt
              .split(/(⟦[^⟧]*⟧)/u)
              .map((part, i) => (i % 2 ? <mark key={i}>{part.slice(1, -1)}</mark> : part))}
          </p>
        </Link>
      ))}
      <div className="flex justify-between">
        {offset > 0 && (
          <button className="compact" onClick={() => move(offset - limit)}>
            {labels.previous}
          </button>
        )}
        {offset + limit < total && (
          <button className="compact ml-auto" onClick={() => move(offset + limit)}>
            {labels.next}
          </button>
        )}
      </div>
    </section>
  );
}
