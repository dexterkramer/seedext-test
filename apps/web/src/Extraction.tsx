import { ExtractionDetails } from './ExtractionDetails';
import { t, percent } from './i18n';
import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CircleCheck, LoaderCircle, RotateCcw, Sparkles, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';
import { useTRPC, cancellable } from './api';
import { Button, LoadError, Skeleton } from './components/ui';

function Wave() {
  return (
    <svg className="wave" viewBox="0 0 360 184" aria-hidden="true">
      <defs>
        <linearGradient id="tide">
          <stop stopColor="#0d938a" stopOpacity=".08" />
          <stop offset=".42" stopColor="#008477" />
          <stop offset="1" stopColor="#2ebf9a" />
        </linearGradient>
        <linearGradient id="sun" x2="0" y2="1">
          <stop stopColor="#ffba80" />
          <stop offset="1" stopColor="#ffdfb4" />
        </linearGradient>
      </defs>
      <circle cx="238" cy="81" r="52" fill="url(#sun)" />
      {Array.from({ length: 24 }, (_, i) => (
        <path
          key={i}
          d={`M0 ${88 + i * 3} C98 ${15 + i * 5} 121 ${225 - i * 4} 213 ${100 + i * 2} S325 ${10 + i * 6} 390 ${64 + i * 6}`}
          fill="none"
          stroke="url(#tide)"
          strokeWidth="1.35"
        />
      ))}
      <path
        d="M142 19q1 12 12 13-11 1-12 13-1-12-12-13 11-1 12-13M302 20q0 7 7 8-7 0-7 8-1-8-8-8 7-1 8-8"
        fill="#08786d"
      />
    </svg>
  );
}

export function Extraction({ meetingId, empty }: { meetingId: string; empty: boolean }) {
  const api = useTRPC();
  const cache = useQueryClient();
  const input = { meetingId };
  const statusOptions = api.extraction.status.queryOptions(input, {
    ...cancellable,
    refetchInterval: (query) => {
      const state = query.state.data?.state;
      return !query.state.error && (state === 'PENDING' || state === 'PROCESSING') ? 1500 : false;
    },
  });
  const status = useQuery(statusOptions);
  const run = status.data;
  const request = useMutation(api.extraction.request.mutationOptions());
  const retry = useMutation(api.extraction.retry.mutationOptions());
  const busy = request.isPending || retry.isPending;
  const error = request.isError || retry.isError;

  useEffect(() => {
    if (run?.state === 'COMPLETED')
      void cache.invalidateQueries({ queryKey: api.meetings.get.queryKey({ meetingId }) });
  }, [run?.state, run?.generation, meetingId, cache, api]);

  if (status.isPending) return <Skeleton />;
  if (status.isError) return <LoadError retry={status.refetch} label={t.extraction.statusError} />;
  const details =
    run && (run.state === 'COMPLETED' || run.state === 'FAILED') ? (
      <ExtractionDetails
        key={run.runId + ':' + run.generation}
        meetingId={meetingId}
        runId={run.runId}
        generation={run.generation}
      />
    ) : null;
  if (run?.errorCode === 'BUDGET_EXHAUSTED')
    return (
      <>
        <p role="alert" className="mb-6 rounded-xl bg-orange-50 p-5 text-orange-900">
          {t.extraction.budget}
        </p>
        {details}
      </>
    );
  if (run?.state === 'COMPLETED')
    return (
      <>
        <p role="status" className="mb-6 flex items-center gap-2 text-sm font-medium text-primary">
          <CircleCheck size={18} />
          {empty ? t.extraction.noResults : t.extraction.completed}
        </p>
        {details}
      </>
    );
  const failed = run?.state === 'FAILED';
  const failureMessage =
    run?.errorCode === 'PROVIDER_QUOTA_EXHAUSTED'
      ? t.extraction.quota
      : run?.errorCode === 'START_FAILED'
        ? t.extraction.startError
        : t.extraction.failure;
  const active = run?.state === 'PENDING' || run?.state === 'PROCESSING';
  function launch() {
    const callbacks = {
      onSuccess: (value: NonNullable<typeof run>) => {
        cache.setQueryData(statusOptions.queryKey, value);
        if (value.state === 'PENDING' || value.state === 'PROCESSING')
          toast.success(t.extraction.started);
      },
      onError: () => {
        void status.refetch();
      },
    };
    if (run?.state === 'FAILED')
      retry.mutate({ meetingId, runId: run.runId, generation: run.generation }, callbacks);
    else request.mutate(input, callbacks);
  }
  return (
    <>
      <section className={'extraction ' + (failed ? 'failed' : '')} aria-live="polite">
        <Wave />
        <div className="relative max-w-[26rem]">
          <h3 className="section-title">
            {failed ? (
              <TriangleAlert />
            ) : active ? (
              <LoaderCircle className="motion-safe:animate-spin" />
            ) : (
              <Sparkles />
            )}
            {failed
              ? t.extraction.failed
              : active
                ? run.state === 'PENDING'
                  ? t.extraction.queued
                  : t.extraction.running
                : t.extraction.heading}
          </h3>
          <p className="mt-2 mb-4 text-sm leading-6">
            {failed ? failureMessage : active ? t.extraction.background : t.extraction.description}
          </p>
          {active ? (
            <div className="flex items-center gap-3">
              <progress
                className="w-full accent-primary"
                aria-label={t.extraction.progress}
                value={run.progress}
                max={100}
              />
              <b className="whitespace-nowrap text-sm">{percent.format(run.progress / 100)}</b>
            </div>
          ) : (
            <Button disabled={busy} onClick={launch}>
              {failed ? <RotateCcw /> : <Sparkles />}
              {busy ? t.extraction.sending : failed ? t.extraction.retry : t.extraction.start}
            </Button>
          )}
          {error && !active && (
            <p className="mt-3 text-sm text-red-800" role="alert">
              {t.extraction.requestError}
            </p>
          )}
        </div>
      </section>
      {details}
    </>
  );
}
