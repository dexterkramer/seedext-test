import { z } from 'zod';
import { demoUserId, meetingInput } from './ids.js';

const itemId = z.string().min(1).max(128);
const status = z.enum(['OPEN', 'DONE']);
const assignee = z
  .union([
    z.strictObject({ userId: demoUserId }),
    z.strictObject({ label: z.string().trim().min(1).max(200) }),
  ])
  .nullable();
const dueDate = z.iso.date().nullable();
const content = { id: itemId, title: z.string(), description: z.string().nullable() };
const action = z.strictObject({
  ...content,
  kind: z.literal('ACTION'),
  actionStatus: status,
  assignee,
  dueDate,
});
const decision = z.strictObject({ ...content, kind: z.literal('DECISION') });
export const publishedItem = z.discriminatedUnion('kind', [action, decision]);
const review = {
  // Revision snapshots written before manual creation always came from extraction.
  creation: z.enum(['EXTRACTION', 'MANUAL']).default('EXTRACTION'),
  version: z.int().positive(),
  reviewState: z.enum(['DRAFT', 'APPROVED', 'REJECTED']),
  sourceSegmentIds: z.array(z.string()),
};
export const reviewItem = z.discriminatedUnion('kind', [
  action.extend(review),
  decision.extend(review),
]);
export type ReviewItem = z.infer<typeof reviewItem>;
export const myAction = action.extend({
  meetingId: meetingInput.shape.meetingId,
  meetingTitle: z.string(),
});

export const itemInput = meetingInput.extend({ itemId });
const textFields = {
  title: z.string().trim().min(1).max(500),
  description: z.string().trim().max(5000).nullable().optional(),
};
const actionFields = z.strictObject({
  kind: z.literal('ACTION'),
  ...textFields,
  assignee: assignee.optional(),
  dueDate: dueDate.optional(),
});
const decisionFields = z.strictObject({ kind: z.literal('DECISION'), ...textFields });
export const createInput = meetingInput.extend({
  segmentId: z
    .string()
    .regex(/^s[1-9]\d{0,8}$/)
    .optional(),
  fields: z.discriminatedUnion('kind', [actionFields, decisionFields]),
});
export type CreateInput = z.infer<typeof createInput>;
const edit = z
  .discriminatedUnion('kind', [
    actionFields.partial({ title: true }),
    decisionFields.partial({ title: true }),
  ])
  .refine((fields) => Object.keys(fields).length > 1);
export const updateInput = itemInput.extend({
  expectedVersion: z.int().positive(),
  change: z.discriminatedUnion('type', [
    z.strictObject({ type: z.literal('edit'), fields: edit }),
    z.strictObject({ type: z.literal('review'), reviewState: z.enum(['APPROVED', 'REJECTED']) }),
    z.strictObject({ type: z.literal('status'), actionStatus: status }),
  ]),
});
export type UpdateInput = z.infer<typeof updateInput>;
const actor = z.enum(['USER', 'AI', 'SYSTEM']);
export const revision = z.strictObject({
  version: review.version,
  origin: actor,
  actorId: demoUserId.nullable(),
  createdAt: z.iso.datetime(),
  snapshot: reviewItem,
});
export const activityEvent = z.strictObject({
  id: z.string(),
  eventType: z.string(),
  actorType: actor,
  actorId: demoUserId.nullable(),
  targetType: z.string(),
  targetId: z.string(),
  createdAt: z.iso.datetime(),
});
export const shareInput = meetingInput.extend({ recipientId: demoUserId });
export const share = z.strictObject({
  recipientId: demoUserId,
  origin: z.enum(['IMPORTED', 'USER']),
  grantedById: demoUserId.nullable(),
  createdAt: z.iso.datetime(),
});
