import { z } from 'zod';

export const demoUserId = z.string().regex(/^u-\d{3}$/);
export const meetingInput = z.strictObject({ meetingId: z.string().regex(/^m-\d{3}$/) });
