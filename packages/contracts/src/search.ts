import { z } from 'zod';
import { demoUserId, meetingInput } from './ids.js';
import { transcriptSegment } from './meetings.js';

export const searchTerm = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .refine((value) => !value.includes('\0'));
const filters = meetingInput.partial().extend({
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  limit: z.int().min(1).max(20).default(10),
  offset: z.int().min(0).max(10000).default(0),
});
const ordered = ({ from, to }: { from?: string; to?: string }) => !from || !to || from <= to;
const kind = z.enum(['ACTION', 'DECISION']);
const actionStatus = z.enum(['OPEN', 'DONE']);
export const itemSearch = filters
  .extend({
    query: searchTerm.optional(),
    kind: kind.optional(),
    actionStatus: actionStatus.optional(),
    reviewState: z.enum(['DRAFT', 'APPROVED', 'REJECTED']).optional(),
    assigneeId: demoUserId.optional(),
  })
  .refine(ordered);
export const transcriptSearch = filters.extend({ query: searchTerm }).refine(ordered);

const hit = meetingInput.extend({
  id: z.string(),
  meetingTitle: z.string(),
  excerpt: z.string().max(640),
});
const page = { total: z.int().nonnegative() };
export const itemPage = z.strictObject({
  ...page,
  rows: hit
    .extend({ title: z.string(), kind, actionStatus: actionStatus.nullable() })
    .array()
    .max(20),
});
export const transcriptPage = z.strictObject({
  ...page,
  rows: hit
    .extend(transcriptSegment.pick({ speaker: true, start: true, end: true }).shape)
    .array()
    .max(20),
});
export const searchTranscriptArgs = z.strictObject({
  query: searchTerm,
  limit: z.int().min(1).max(5).default(3),
});
export const getSegmentsArgs = z.strictObject({
  ids: z
    .array(z.string().regex(/^s[1-9]\d{0,6}$/))
    .min(1)
    .max(5),
});
