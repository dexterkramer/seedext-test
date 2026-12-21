import { z } from 'zod';

export const demoUserId = z.uuidv4();
export const meetingInput = z.strictObject({ meetingId: z.uuidv4() });
