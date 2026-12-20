import { useState, createContext, useContext } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Activity, UserPlus, ArrowLeft, ChevronRight } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { Button, LoadError, Skeleton, Card } from './components/ui';
import { cancellable, useTRPC } from './api';
import { t } from './i18n';
import { dateLabel } from './dates';

export const DirectoryContext = createContext<readonly { id: string; name: string }[]>([]);
export function Person({ id }: { id: string }) {
  return <>{useContext(DirectoryContext).find((user) => user.id === id)?.name ?? id}</>;
}

export function useColleagues(meetingId: string, enabled = true) {
  return useQuery(
    useTRPC().meetings.colleagues.queryOptions({ meetingId }, { ...cancellable, enabled }),
  );
}

export function Collaboration({ meetingId, owner }: { meetingId: string; owner: boolean }) {
  const [panel, setPanel] = useState<'share' | 'activity'>();
  return (
    <section className="mb-6">
      <div className="flex flex-wrap gap-3">
        {owner && (
          <button
            className="compact"
            aria-expanded={panel === 'share'}
            onClick={() => setPanel(panel === 'share' ? undefined : 'share')}
          >
            <UserPlus />
            {t.team.share}
          </button>
        )}
        <button
          className="compact"
          aria-expanded={panel === 'activity'}
          onClick={() => setPanel(panel === 'activity' ? undefined : 'activity')}
        >
          <Activity />
          {t.team.activity}
        </button>
      </div>
      {owner && panel === 'share' && <Shares meetingId={meetingId} />}
      {panel === 'activity' && <Feed meetingId={meetingId} />}
    </section>
  );
}

function Shares({ meetingId }: { meetingId: string }) {
  const api = useTRPC();
  const cache = useQueryClient();
  const members = useColleagues(meetingId);
  const list = useQuery(api.shares.list.queryOptions({ meetingId }, cancellable));
  const form = useForm<{ recipientId: string }>();
  const grant = useMutation(api.shares.grant.mutationOptions());
  const revoke = useMutation(api.shares.revoke.mutationOptions());
  const busy = grant.isPending || revoke.isPending;
  function change(recipientId: string, add: boolean) {
    grant.reset();
    revoke.reset();
    const mutation = add ? grant : revoke;
    mutation.mutate(
      { meetingId, recipientId },
      {
        onSuccess: async () => {
          form.reset();
          await cache.invalidateQueries({ queryKey: api.shares.list.queryKey({ meetingId }) });
        },
      },
    );
  }
  if (list.isError || members.isError)
    return (
      <LoadError
        label={t.team.error}
        retry={() => {
          void list.refetch();
          void members.refetch();
        }}
      />
    );
  if (list.isPending || members.isPending) return <Skeleton />;
  const eligible = members.data.filter(
    (user) => !user.participant && !list.data.some((row) => row.recipientId === user.id),
  );
  return (
    <Card className="mt-3 space-y-3 p-5">
      <p className="text-sm text-muted">{t.team.scope}</p>
      {eligible.length > 0 && (
        <form
          className="flex flex-wrap gap-2"
          onSubmit={form.handleSubmit(({ recipientId }) => change(recipientId, true))}
        >
          <select
            className="field flex-1"
            aria-label={t.team.recipient}
            required
            {...form.register('recipientId', { required: true })}
          >
            <option value="">{t.team.recipient}</option>
            {eligible.map((user) => (
              <option key={user.id} value={user.id}>
                {user.name}
              </option>
            ))}
          </select>
          <Button type="submit" disabled={busy}>
            {t.team.grant}
          </Button>
        </form>
      )}
      {list.data.map(({ recipientId }) => (
        <div
          key={recipientId}
          className="flex items-center justify-between gap-2 border-t border-line pt-3 text-sm"
        >
          <span>
            <Person id={recipientId} />
          </span>
          <button
            className="text-button text-red-800"
            disabled={busy}
            onClick={() => change(recipientId, false)}
          >
            {t.team.revoke}
          </button>
        </div>
      ))}
      {(grant.isError || revoke.isError) && <p role="alert">{t.team.error}</p>}
    </Card>
  );
}

function Feed({ meetingId }: { meetingId: string }) {
  const api = useTRPC();
  const events = useQuery(api.meetings.activity.queryOptions({ meetingId }, cancellable));
  if (events.isError) return <LoadError label={t.team.error} retry={events.refetch} />;
  if (events.isPending) return <Skeleton />;
  const labels: Record<string, string> = t.events;
  return (
    <Card className="mt-3 max-h-80 overflow-auto px-5 text-sm">
      {!events.data.length && <p className="py-4">{t.team.noActivity}</p>}
      {events.data.map((event) => (
        <div key={event.id} className="border-b border-line py-3 last:border-0">
          <strong>
            {Object.hasOwn(labels, event.eventType) ? labels[event.eventType] : t.team.activity}
          </strong>
          {event.targetType === 'USER' && (
            <>
              {' '}
              · <Person id={event.targetId} />
            </>
          )}
          <p className="text-xs text-muted">
            {event.actorId ? <Person id={event.actorId} /> : t.team.system} ·{' '}
            {dateLabel(event.createdAt, { dateStyle: 'medium', timeStyle: 'short' })}
          </p>
        </div>
      ))}
    </Card>
  );
}

export function MyActions() {
  const api = useTRPC();
  const mine = useQuery(api.items.myActions.queryOptions(undefined, cancellable));
  return (
    <main className="mx-auto max-w-3xl space-y-4 p-6">
      <Link className="text-button" to="/">
        <ArrowLeft size={16} />
        {t.meetings.back}
      </Link>
      <h1 className="text-2xl font-bold">{t.team.mine}</h1>
      {mine.isError ? (
        <LoadError label={t.team.error} retry={mine.refetch} />
      ) : mine.isPending ? (
        <Skeleton />
      ) : !mine.data.length ? (
        <p>{t.team.noActions}</p>
      ) : (
        mine.data.map((row) => (
          <Link
            key={row.meetingId + ':' + row.id}
            className="flex items-center justify-between rounded-xl border border-line p-5 hover:border-primary"
            to={'/reunions/' + row.meetingId}
          >
            <div>
              <p className="text-sm text-muted">{row.meetingTitle}</p>
              <strong>{row.title}</strong>
              <p className="text-sm text-primary">
                {row.actionStatus === 'DONE' ? t.results.done : t.work.open}
                {row.dueDate && ' · ' + dateLabel(row.dueDate, { dateStyle: 'medium' })}
              </p>
            </div>
            <ChevronRight className="shrink-0" />
          </Link>
        ))
      )}
    </main>
  );
}
