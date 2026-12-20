import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReviewItem, UpdateInput, publishedItem } from '@seedext/contracts';
import { Check, PencilLine, Quote, X } from 'lucide-react';
import { cancellable, useTRPC } from './api';
import { t } from './i18n';
import { dateLabel } from './dates';
import { Button, LoadError, Skeleton } from './components/ui';
import { Person, useColleagues } from './Collaboration';

export function Assignment({ item }: { item: z.infer<typeof publishedItem> }) {
  if (item.kind !== 'ACTION') return null;
  const person = item.assignee;
  return (
    <p className="mt-2 text-sm text-muted">
      {person ? (
        'userId' in person ? (
          <Person id={person.userId} />
        ) : (
          <>
            {person.label} ({t.work.unresolved})
          </>
        )
      ) : (
        t.work.unassigned
      )}
      {item.dueDate && (
        <>
          {' '}
          · {t.work.due} {dateLabel(item.dueDate, { dateStyle: 'medium' })}
        </>
      )}
    </p>
  );
}

type Props = { meetingId: string; item: ReviewItem };
function Evidence({ meetingId, item }: Props) {
  const api = useTRPC();
  const transcript = useQuery(
    api.meetings.transcript.queryOptions({ meetingId }, { ...cancellable, staleTime: Infinity }),
  );
  if (transcript.isError)
    return <LoadError label={t.transcript.error} retry={transcript.refetch} />;
  if (transcript.isPending) return <Skeleton />;
  return (
    <div className="mt-3 space-y-3">
      {item.sourceSegmentIds.map((id) => {
        const segment = transcript.data.segments.find((s) => s.id === id);
        return segment ? (
          <blockquote key={id} className="border-l-2 border-primary bg-slate-50 p-3 text-sm">
            <strong className="text-primary">
              {segment.speaker} · {id}
            </strong>
            <p>{segment.text}</p>
          </blockquote>
        ) : (
          <p key={id}>{t.work.missing}</p>
        );
      })}
    </div>
  );
}

const fields = z
  .object({
    title: z.string().trim().min(1).max(500),
    description: z.string().trim().max(5000),
    due: z.union([z.literal(''), z.iso.date()]),
    person: z.string(),
    label: z.string().trim().max(200),
  })
  .refine((data) => data.person !== 'label' || data.label.length > 0, { path: ['label'] });

function Editor({
  meetingId,
  item,
  save,
  cancel,
  disabled,
}: Props & {
  save: (change: UpdateInput['change']) => void;
  cancel: () => void;
  disabled: boolean;
}) {
  const action = item.kind === 'ACTION';
  const a = action ? item.assignee : null;
  const members = useColleagues(meetingId, action);
  const {
    register,
    watch,
    handleSubmit,
    formState: { errors },
  } = useForm<z.infer<typeof fields>>({
    resolver: zodResolver(fields),
    defaultValues: {
      title: item.title,
      description: item.description ?? '',
      due: action ? (item.dueDate ?? '') : '',
      person: a ? ('userId' in a ? a.userId : 'label') : '',
      label: a && 'label' in a ? a.label : '',
    },
  });
  if (action && members.isError)
    return (
      <>
        <LoadError label={t.team.error} retry={members.refetch} />
        <button className="compact" onClick={cancel}>
          {t.work.cancel}
        </button>
      </>
    );
  if (action && members.isPending) return <Skeleton />;
  return (
    <form
      className="mt-3 space-y-3 text-sm"
      noValidate
      onSubmit={handleSubmit((values) => {
        const common = { title: values.title, description: values.description || null };
        save({
          type: 'edit',
          fields: action
            ? {
                ...common,
                kind: 'ACTION',
                dueDate: values.due || null,
                assignee:
                  values.person === 'label'
                    ? { label: values.label }
                    : values.person
                      ? { userId: values.person }
                      : null,
              }
            : { ...common, kind: 'DECISION' },
        });
      })}
    >
      <label>
        {t.work.title}
        <input className="field" aria-invalid={!!errors.title} {...register('title')} />
      </label>
      <label>
        {t.work.description}
        <textarea
          className="field"
          rows={3}
          aria-invalid={!!errors.description}
          {...register('description')}
        />
      </label>
      {action && (
        <>
          <div className="grid gap-3 lg:grid-cols-2">
            <label>
              {t.work.assignee}
              <select className="field" {...register('person')}>
                <option value="">{t.work.unassigned}</option>
                <option value="label">{t.work.unresolved}</option>
                {members.data?.map((user) => (
                  <option key={user.id} value={user.id}>
                    {user.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t.work.due}
              <input
                type="date"
                className="field"
                aria-invalid={!!errors.due}
                {...register('due')}
              />
            </label>
          </div>
          {watch('person') === 'label' && (
            <label>
              {t.work.label}
              <input className="field" aria-invalid={!!errors.label} {...register('label')} />
            </label>
          )}
        </>
      )}
      {Object.keys(errors).length > 0 && (
        <p role="alert" className="text-red-800">
          {t.work.invalid}
        </p>
      )}
      <p className="text-xs text-muted">{t.work.warning}</p>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={disabled}>
          {t.work.save}
        </Button>
        <button type="button" className="compact" onClick={cancel}>
          {t.work.cancel}
        </button>
      </div>
    </form>
  );
}

export function Review({ meetingId, item }: Props) {
  const api = useTRPC();
  const cache = useQueryClient();
  // Keep the version seen when editing began, even if a focus refetch updates the card.
  const [editing, setEditing] = useState<ReviewItem>();
  const [show, setShow] = useState(false);
  const update = useMutation(api.items.update.mutationOptions());
  const conflict = update.error?.data?.code === 'CONFLICT';
  async function refresh() {
    await Promise.all([
      cache.invalidateQueries({ queryKey: api.meetings.get.queryKey({ meetingId }) }),
      cache.invalidateQueries({ queryKey: api.meetings.activity.queryKey({ meetingId }) }),
      cache.invalidateQueries({ queryKey: api.items.myActions.queryKey() }),
    ]);
  }
  function close() {
    setEditing(undefined);
    update.reset();
  }
  function submit(change: UpdateInput['change']) {
    update.mutate(
      { meetingId, itemId: item.id, expectedVersion: editing?.version ?? item.version, change },
      {
        onSuccess: () => {
          close();
          void refresh();
        },
      },
    );
  }
  return (
    <>
      {item.sourceSegmentIds.length > 0 && (
        <button className="text-button mt-3" aria-expanded={show} onClick={() => setShow(!show)}>
          <Quote size={15} />
          {t.work.source}
        </button>
      )}
      {show && <Evidence meetingId={meetingId} item={item} />}
      {editing ? (
        <Editor
          meetingId={meetingId}
          item={editing}
          save={submit}
          cancel={close}
          disabled={update.isPending || conflict}
        />
      ) : (
        <fieldset disabled={update.isPending || conflict} className="mt-4 flex flex-wrap gap-2">
          <button className="compact" onClick={() => setEditing(item)}>
            <PencilLine />
            {t.work.edit}
          </button>
          {item.reviewState !== 'APPROVED' && (
            <button
              className="compact accept"
              onClick={() => submit({ type: 'review', reviewState: 'APPROVED' })}
            >
              <Check />
              {t.work.approve}
            </button>
          )}
          {item.reviewState !== 'REJECTED' && (
            <button
              className="compact"
              onClick={() => submit({ type: 'review', reviewState: 'REJECTED' })}
            >
              <X />
              {t.work.reject}
            </button>
          )}
          {item.kind === 'ACTION' && item.reviewState !== 'REJECTED' && (
            <button
              className="compact"
              onClick={() =>
                submit({
                  type: 'status',
                  actionStatus: item.actionStatus === 'OPEN' ? 'DONE' : 'OPEN',
                })
              }
            >
              {item.actionStatus === 'OPEN' ? t.work.complete : t.work.reopen}
            </button>
          )}
        </fieldset>
      )}
      {update.isError && (
        <div role="alert" className="mt-3 rounded-xl bg-orange-50 p-3 text-sm text-orange-900">
          {conflict ? t.work.conflict : t.work.error}
          {conflict && (
            <button
              className="text-button mt-2"
              onClick={() => {
                void refresh();
                close();
              }}
            >
              {t.work.reload}
            </button>
          )}
        </div>
      )}
    </>
  );
}
