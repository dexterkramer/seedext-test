import { z } from 'zod';

import { demoUserId, meetingInput } from './ids.js';
import { publishedItem, reviewItem } from './items.js';
export const demoUser = z.strictObject({ id: demoUserId, name: z.string() });
export const colleague = demoUser.extend({ participant: z.boolean() });
export const viewerSchema = demoUser.extend({
  organizationId: z.uuidv4(),
  role: z.enum(['ADMIN', 'MEMBER']),
});
export type Viewer = z.infer<typeof viewerSchema>;

export const meetingSummary = z.strictObject({
  id: meetingInput.shape.meetingId,
  title: z.string(),
  startedAt: z.iso.datetime(),
});

export const sharedMeeting = meetingSummary.extend({
  access: z.literal('shared'),
  results: z.array(publishedItem),
});
export const privateMeeting = meetingSummary.extend({
  access: z.enum(['owner', 'participant']),
  extractionMode: z.enum(['simulated', 'llm']),
  durationMinutes: z.number().int().positive(),
  language: z.string(),
  source: z.enum(['ASSISTANT', 'IMPORT']),
  canReadTranscript: z.literal(true),
  canReadActivity: z.literal(true),
  results: z.array(reviewItem),
});
export const meetingDetail = z.discriminatedUnion('access', [sharedMeeting, privateMeeting]);
export const transcriptSegment = z.strictObject({
  id: z.string(),
  position: z.int().positive(),
  speaker: z.string(),
  start: z.number(),
  end: z.number(),
  text: z.string(),
});
export const transcriptSchema = z.strictObject({
  meetingId: meetingInput.shape.meetingId,
  segments: z.array(transcriptSegment),
});
