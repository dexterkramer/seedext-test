import { z } from 'zod';

export const applicationName = z.enum(['api', 'web', 'worker']);
export type ApplicationName = z.infer<typeof applicationName>;
export * from './meetings.js';
