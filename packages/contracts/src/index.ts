import { z } from 'zod';

export const applicationName = z.enum(['api', 'web', 'worker']);
export type ApplicationName = z.infer<typeof applicationName>;
export * from './meetings.js';
export * from './ids.js';
export * from './items.js';
export * from './extraction.js';
export * from './search.js';
