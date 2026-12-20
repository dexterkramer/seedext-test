import { z } from 'zod';

export const demoUserId = z.string().regex(/^u-\d{3}$/);
export const demoUser = z.strictObject({ id: demoUserId, name: z.string() });
export const viewerSchema = demoUser.extend({
  organizationId: z.string(),
  role: z.enum(['ADMIN', 'MEMBER']),
});
export type Viewer = z.infer<typeof viewerSchema>;

export const meetingInput = z.strictObject({ meetingId: z.string().regex(/^m-\d{3}$/) });
export const meetingSummary = z.strictObject({
  id: meetingInput.shape.meetingId,
  title: z.string(),
  startedAt: z.iso.datetime(),
});

const resultSummary = z.strictObject({
  id: z.string(),
  kind: z.enum(['ACTION', 'DECISION']),
  title: z.string(),
  description: z.string().nullable(),
});
export const sharedMeeting = meetingSummary.extend({
  access: z.literal('shared'),
  results: z.array(resultSummary),
});
export const privateMeeting = meetingSummary.extend({
  access: z.enum(['owner', 'participant']),
  durationMinutes: z.number().int().positive(),
  language: z.string(),
  source: z.enum(['ASSISTANT', 'IMPORT']),
  canReadTranscript: z.literal(true),
  canReadActivity: z.literal(true),
  results: z.array(
    resultSummary.extend({ reviewState: z.enum(['DRAFT', 'APPROVED', 'REJECTED']) }),
  ),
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
