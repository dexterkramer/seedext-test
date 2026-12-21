import type { RetryInput } from '@seedext/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { cancellable, useTRPC } from './api';
import { LoadError, Skeleton } from './components/ui';
import { language, t } from './i18n';

const number = new Intl.NumberFormat(language);
const seconds = new Intl.NumberFormat(language, {
  style: 'unit',
  unit: 'second',
  maximumFractionDigits: 2,
});
const labels = t.stats;

export function ExtractionDetails(input: RetryInput) {
  const [open, setOpen] = useState(false);
  return (
    <details
      className="mb-6 rounded-xl border border-line bg-white px-4 text-sm"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary className="cursor-pointer py-3 font-semibold text-primary">{labels.heading}</summary>
      {open && <Statistics {...input} />}
    </details>
  );
}

function Statistics(input: RetryInput) {
  const api = useTRPC();
  const query = useQuery(api.extraction.details.queryOptions(input, cancellable));
  if (query.isPending) return <Skeleton />;
  if (query.isError) return <LoadError label={labels.error} retry={query.refetch} />;
  const { mode, models, durationMs, chunks, actions, decisions, usage } = query.data;
  const live = mode === 'llm';
  const rows: [string, number | string][] = [[labels.provider, labels[mode]]];
  if (models.length) rows.push([labels.models, models.join(', ')]);
  if (durationMs !== null) rows.push([labels.duration, seconds.format(durationMs / 1000)]);
  rows.push([labels.chunks, chunks], [labels.actions, actions], [labels.decisions, decisions]);
  if (usage) {
    rows.push(
      [labels.reused, usage.cacheHits],
      [live ? labels.calls : labels.simCalls, usage.calls],
      [labels.retries, usage.retries],
    );
    if (usage.unsettled) rows.push([labels.unsettled, usage.unsettled]);
    rows.push([labels.input, usage.inputTokens], [labels.output, usage.outputTokens]);
    if (live) rows.push([labels.cached, usage.cachedInputTokens]);
    rows.push([labels.total, usage.inputTokens + usage.outputTokens]);
  }
  return (
    <>
      <dl className="grid gap-x-6 sm:grid-cols-2">
        {rows.map(([label, value]) => (
          <div
            key={label}
            className="flex items-baseline justify-between gap-3 border-t border-line py-2"
          >
            <dt className="text-muted">{label}</dt>
            <dd className="text-right font-semibold tabular-nums wrap-anywhere">
              {typeof value === 'number' ? number.format(value) : value}
            </dd>
          </div>
        ))}
      </dl>
      <p className="py-3 text-xs leading-5 text-muted">
        {!usage ? labels.unavailable : live ? labels.reported : labels.estimated}
      </p>
      {usage?.incomplete && (
        <p className="pb-3 text-xs text-amber-900">{live ? labels.partial : labels.reserved}</p>
      )}
    </>
  );
}
