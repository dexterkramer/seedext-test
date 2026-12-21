import {
  AbilityBuilder,
  type Ability,
  type ForcedSubject,
  type TaggedSubject,
} from '@casl/ability';
import { accessibleBy, createPrismaAbility, type PrismaQueryOf } from '@casl/prisma/runtime';
import type { Viewer } from '@seedext/contracts';
import type { Meeting, Prisma } from './generated/client.js';

type Action = 'read' | 'readPrivate' | 'edit' | 'manageShares' | 'extract';
type MeetingAbility = Ability<
  [Action, Meeting & ForcedSubject<'Meeting'>],
  PrismaQueryOf<Prisma.TypeMap>,
  TaggedSubject
>;

export function meetingAbility({ id, organizationId }: Viewer) {
  const { can, build } = new AbilityBuilder<MeetingAbility>(createPrismaAbility);
  can(['read', 'readPrivate', 'edit', 'extract', 'manageShares'], 'Meeting', {
    organizationId,
    ownerId: id,
  });
  can(['read', 'readPrivate', 'edit', 'extract'], 'Meeting', {
    organizationId,
    participants: { some: { userId: id, organizationId } },
  });
  can('read', 'Meeting', { organizationId, shares: { some: { recipientId: id, organizationId } } });
  return build();
}

export function meetingWhere(
  viewer: Viewer,
  action: Action,
  meetingId?: string,
): Prisma.MeetingWhereInput {
  return {
    organizationId: viewer.organizationId,
    id: meetingId,
    AND: [accessibleBy(meetingAbility(viewer), action).ofType('Meeting')],
  };
}
