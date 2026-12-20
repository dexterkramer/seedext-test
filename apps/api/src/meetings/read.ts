import type { Viewer } from '@seedext/contracts';
import type { Database } from '@seedext/db';
import { meetingWhere } from '../authorization/meeting.js';
import { requireMeeting } from '../authorization/access.js';
import { publicFields, privateFields, published, snapshot } from '../items/projection.js';

const metadata = { id: true, title: true, startedAt: true } as const;

export async function colleagues(db: Database, viewer: Viewer, meetingId: string) {
  await requireMeeting(db, viewer, meetingId, 'readPrivate');
  const rows = await db.user.findMany({
    where: { organizationId: viewer.organizationId },
    select: {
      id: true,
      name: true,
      participation: {
        where: {
          organizationId: viewer.organizationId,
          meeting: meetingWhere(viewer, 'readPrivate', meetingId),
        },
        select: { meetingId: true },
      },
    },
    orderBy: { name: 'asc' },
  });
  return rows.map(({ id, name, participation }) => ({
    id,
    name,
    participant: id === viewer.id || participation.length > 0,
  }));
}

export async function listMeetings(db: Database, viewer: Viewer) {
  const rows = await db.meeting.findMany({
    where: meetingWhere(viewer, 'read'),
    select: metadata,
    orderBy: [{ startedAt: 'desc' }, { id: 'asc' }],
  });
  return rows.map((row) => ({ ...row, startedAt: row.startedAt.toISOString() }));
}

export async function getMeeting(db: Database, viewer: Viewer, id: string) {
  const member = await db.meeting.findFirst({
    where: meetingWhere(viewer, 'readPrivate', id),
    select: {
      ...metadata,
      ownerId: true,
      durationMinutes: true,
      language: true,
      source: true,
      items: {
        where: { organizationId: viewer.organizationId },
        select: privateFields,
        orderBy: { id: 'asc' },
      },
    },
  });
  if (member) {
    const { ownerId, items, startedAt, ...fields } = member;
    return {
      ...fields,
      startedAt: startedAt.toISOString(),
      access: ownerId === viewer.id ? 'owner' : 'participant',
      canReadTranscript: true,
      canReadActivity: true,
      results: items.map(snapshot),
    } as const;
  }
  // Resolve visibility again in the shared query and never fetch private columns here.
  const shared = await db.meeting.findFirst({
    where: meetingWhere(viewer, 'read', id),
    select: {
      ...metadata,
      items: {
        where: { organizationId: viewer.organizationId, reviewState: 'APPROVED' },
        select: publicFields,
        orderBy: { id: 'asc' },
      },
    },
  });
  if (!shared) return null;
  return {
    id: shared.id,
    title: shared.title,
    startedAt: shared.startedAt.toISOString(),
    access: 'shared',
    results: shared.items.map(published),
  } as const;
}

export async function getTranscript(db: Database, viewer: Viewer, id: string) {
  const row = await db.meeting.findFirst({
    where: meetingWhere(viewer, 'readPrivate', id),
    select: {
      segments: {
        select: { id: true, position: true, speaker: true, start: true, end: true, text: true },
        orderBy: { position: 'asc' },
      },
    },
  });
  if (row) return { meetingId: id, segments: row.segments };
  const visible = await db.meeting.findFirst({
    where: meetingWhere(viewer, 'read', id),
    select: { id: true },
  });
  return visible ? 'FORBIDDEN' : 'NOT_FOUND';
}
