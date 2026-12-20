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

type Detail = z.infer<typeof meetingDetail>;
const access = { owner: 'Propriétaire', participant: 'Participant', shared: 'Lecture seule' };

export function Meeting({ meetingId }: { meetingId: string }) {
  const api = useTRPC();
  const detail = useQuery(api.meetings.get.queryOptions({ meetingId }, cancellable));
  if (detail.isPending) return <Skeleton />;
  if (detail.isError)
    return <LoadError retry={detail.refetch} label="Réunion indisponible ou accès retiré." />;
  const meeting = detail.data;
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3 text-xs font-medium text-muted">
        <span className="tag">
          <LockKeyhole size={13} />
          {access[meeting.access]}
        </span>
        {meeting.access !== 'shared' && (
          <span className="inline-flex items-center gap-1.5">
            <AudioLines size={15} />
            {meeting.source === 'IMPORT' ? 'Audio importé' : 'Assistant de réunion'}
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
          {meeting.access !== 'shared' && ' · ' + meeting.durationMinutes + ' min'}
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
          <Extraction meetingId={meetingId} empty={meeting.results.length === 0} />
          {meeting.results.length > 0 && <Results meeting={meeting} />}
          <Transcript meetingId={meetingId} />
        </>
      )}
    </>
  );
}

function Results({ meeting }: { meeting: Detail }) {
  return (
    <section className="mb-8 space-y-3">
      <h3 className="section-title">
        {meeting.access === 'shared' ? 'Résultats approuvés' : 'Résultats de l’extraction'}
      </h3>
      {!meeting.results.length && (
        <p className="text-sm text-muted">Aucun résultat approuvé pour le moment.</p>
      )}
      {meeting.results.map((item) => (
        <Card key={item.id} className="flex items-start gap-4 p-5">
          <span className={item.kind === 'ACTION' ? 'symbol' : 'symbol decision'}>
            {item.kind === 'ACTION' ? <CheckSquare2 /> : <Milestone />}
          </span>
          <div>
            <div className="mb-1.5 flex flex-wrap gap-2 text-xs font-semibold text-muted">
              {item.kind === 'ACTION' ? 'Action' : 'Décision'}
              {'reviewState' in item && (
                <span>
                  ·{' '}
                  {
                    { DRAFT: 'Brouillon', APPROVED: 'Approuvé', REJECTED: 'Rejeté' }[
                      item.reviewState
                    ]
                  }
                </span>
              )}
              {item.kind === 'ACTION' && item.actionStatus === 'DONE' && <span>· Terminée</span>}
            </div>
            <h4 className="font-semibold">{item.title}</h4>
            {item.description && <p className="mt-1 text-sm text-muted">{item.description}</p>}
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

function Transcript({ meetingId }: { meetingId: string }) {
  const api = useTRPC();
  const transcript = useQuery(api.meetings.transcript.queryOptions({ meetingId }, cancellable));
  const [limit, setLimit] = useState(5);
  if (transcript.isPending) return <Skeleton />;
  if (transcript.isError)
    return <LoadError retry={transcript.refetch} label="Transcription indisponible." />;
  const { segments } = transcript.data;
  return (
    <section>
      <div className="flex items-center justify-between gap-2 border-b border-line pb-4">
        <h3 className="section-title">
          <FileText size={20} />
          Transcription
        </h3>
        {limit > 5 && (
          <button className="text-button" onClick={() => setLimit(5)}>
            Réduire <ChevronUp size={15} />
          </button>
        )}
      </div>
      {!segments.length && <p className="py-4 text-sm text-muted">Aucune intervention.</p>}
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
          </div>
        </article>
      ))}
      {segments.length > limit && (
        <button className="text-button mx-auto mt-4" onClick={() => setLimit((n) => n + 25)}>
          Voir la suite <ChevronDown size={16} />
        </button>
      )}
    </section>
  );
}
