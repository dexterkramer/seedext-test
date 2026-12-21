import { t, minutes } from './i18n';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AudioLines,
  CalendarDays,
  Clock3,
  FileText,
  LockKeyhole,
  ChevronDown,
  ChevronUp,
  CheckSquare2,
  Milestone,
  Languages,
} from 'lucide-react';
import type { meetingDetail } from '@seedext/contracts';
import type { z } from 'zod';
import { cancellable, useTRPC } from './api';
import { dateLabel } from './dates';
import { Card, LoadError, Skeleton } from './components/ui';
import { Extraction } from './Extraction';
import { Collaboration } from './Collaboration';
import { Assignment, Review, NewItem, type Draft } from './Review';

type Detail = z.infer<typeof meetingDetail>;

export function Meeting({ meetingId }: { meetingId: string }) {
  const api = useTRPC();
  const [draft, setDraft] = useState<Draft>();
  const detail = useQuery(api.meetings.get.queryOptions({ meetingId }, cancellable));
  if (detail.isPending) return <Skeleton />;
  if (detail.isError) return <LoadError retry={detail.refetch} label={t.meetings.detailError} />;
  const meeting = detail.data;
  function creation(segmentId?: string) {
    if (draft)
      return draft.segmentId === segmentId ? (
        <NewItem meetingId={meetingId} draft={draft} close={() => setDraft(undefined)} />
      ) : null;
    return (
      <div className="my-2 flex flex-wrap gap-3">
        <button className="text-button" onClick={() => setDraft({ kind: 'ACTION', segmentId })}>
          {t.work.addAction}
        </button>
        <button className="text-button" onClick={() => setDraft({ kind: 'DECISION', segmentId })}>
          {t.work.addDecision}
        </button>
      </div>
    );
  }
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3 text-xs font-medium text-muted">
        <span className="tag">
          <LockKeyhole size={13} />
          {t.access[meeting.access]}
        </span>
        {meeting.access !== 'shared' && (
          <span className="inline-flex items-center gap-1.5">
            <AudioLines size={15} />
            {meeting.source === 'IMPORT' ? t.meetings.imported : t.meetings.assistant}
          </span>
        )}
      </div>
      <h2 className="meeting-title">{meeting.title}</h2>
      <div className="metadata">
        <span>
          <CalendarDays />
          {dateLabel(meeting.startedAt, {
            weekday: 'long',
            day: 'numeric',
            month: 'long',
            year: 'numeric',
          })}
        </span>
        <span>
          <Clock3 />
          {dateLabel(meeting.startedAt, { hour: '2-digit', minute: '2-digit' })}
          {meeting.access !== 'shared' && ' · ' + minutes.format(meeting.durationMinutes)}
        </span>
        {meeting.access !== 'shared' && (
          <span>
            <Languages />
            {meeting.language.toUpperCase().replaceAll(',', ', ')}
          </span>
        )}
      </div>
      {meeting.access === 'shared' ? (
        <Results meeting={meeting} />
      ) : (
        <>
          <Collaboration meetingId={meetingId} owner={meeting.access === 'owner'} />
          <div className="mb-3 flex flex-wrap items-center gap-2 text-sm text-muted">
            <span
              className={
                meeting.extractionMode === 'llm'
                  ? 'rounded-full bg-amber-100 px-3 py-1 font-semibold text-amber-950'
                  : 'tag'
              }
            >
              {t.stats[meeting.extractionMode]}
            </span>
            {meeting.extractionMode === 'llm' ? t.stats.paid : t.stats.offline}
          </div>
          <Extraction
            meetingId={meetingId}
            empty={!meeting.results.some((item) => item.creation === 'EXTRACTION')}
          />
          {creation()}
          {meeting.results.length > 0 && <Results meeting={meeting} />}
          <Transcript meetingId={meetingId} creation={creation} draft={draft} />
        </>
      )}
    </>
  );
}

function Results({ meeting }: { meeting: Detail }) {
  return (
    <section className="mb-8 space-y-3">
      <h3 className="section-title">
        {meeting.access === 'shared' ? t.results.approved : t.results.heading}
      </h3>
      {!meeting.results.length && <p className="text-sm text-muted">{t.results.empty}</p>}
      {meeting.results.map((item) => (
        <Card key={item.id} className="flex items-start gap-4 p-5">
          <span className={item.kind === 'ACTION' ? 'symbol' : 'symbol decision'}>
            {item.kind === 'ACTION' ? <CheckSquare2 /> : <Milestone />}
          </span>
          <div className="min-w-0 flex-1">
            <div className="mb-1.5 flex flex-wrap gap-2 text-xs font-semibold text-muted">
              {item.kind === 'ACTION' ? t.results.action : t.results.decision}
              {'creation' in item && (
                <span>· {item.creation === 'MANUAL' ? t.work.manual : t.work.extracted}</span>
              )}
              {'reviewState' in item && <span>· {t.review[item.reviewState]}</span>}
              {item.kind === 'ACTION' && item.actionStatus === 'DONE' && (
                <span>· {t.results.done}</span>
              )}
            </div>
            <h4 className="font-semibold">{item.title}</h4>
            {item.description && <p className="mt-1 text-sm text-muted">{item.description}</p>}
            <Assignment item={item} />
            {meeting.access !== 'shared' && 'reviewState' in item && (
              <Review meetingId={meeting.id} item={item} />
            )}
          </div>
        </Card>
      ))}
    </section>
  );
}

function timestamp(time: number) {
  return [Math.floor(time / 60), Math.floor(time % 60)]
    .map((n) => String(n).padStart(2, '0'))
    .join(':');
}

function Transcript({
  meetingId,
  creation,
  draft,
}: {
  meetingId: string;
  creation: (segmentId: string) => React.ReactNode;
  draft?: Draft;
}) {
  const api = useTRPC();
  const transcript = useQuery(api.meetings.transcript.queryOptions({ meetingId }, cancellable));
  const [limit, setLimit] = useState(5);
  if (transcript.isPending) return <Skeleton />;
  if (transcript.isError)
    return <LoadError retry={transcript.refetch} label={t.transcript.error} />;
  const { segments } = transcript.data;
  return (
    <section>
      <div className="flex items-center justify-between gap-2 border-b border-line pb-4">
        <h3 className="section-title">
          <FileText size={20} />
          {t.transcript.heading}
        </h3>
        {limit > 5 && !draft?.segmentId && (
          <button className="text-button" onClick={() => setLimit(5)}>
            {t.transcript.less} <ChevronUp size={15} />
          </button>
        )}
      </div>
      {!segments.length && <p className="py-4 text-sm text-muted">{t.transcript.empty}</p>}
      {segments.slice(0, limit).map((segment) => (
        <article key={segment.id} className="turn">
          <span
            className="avatar"
            data-color={segment.speaker.charCodeAt(0) % 4}
            aria-hidden="true"
          >
            {segment.speaker
              .split(' ')
              .map((word) => word[0])
              .slice(0, 2)
              .join('')
              .toUpperCase()}
          </span>
          <div>
            <h4 className="flex flex-wrap items-center gap-3 text-sm font-semibold">
              {segment.speaker}
              <span className="text-xs font-normal tabular-nums text-muted">
                {timestamp(segment.start)}
              </span>
            </h4>
            <p className="mt-1.5 text-[0.94rem] leading-6 text-slate-600">{segment.text}</p>
            {draft?.segmentId === segment.id ? (
              creation(segment.id)
            ) : (
              <details className={draft ? 'invisible mt-1' : 'mt-1'}>
                <summary className="cursor-pointer text-xs font-medium text-primary">
                  {t.work.fromTurn}
                </summary>
                {creation(segment.id)}
              </details>
            )}
          </div>
        </article>
      ))}
      {segments.length > limit && (
        <button className="text-button mx-auto mt-4" onClick={() => setLimit((n) => n + 25)}>
          {t.transcript.more} <ChevronDown size={16} />
        </button>
      )}
    </section>
  );
}
