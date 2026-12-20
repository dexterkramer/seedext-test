import { z } from 'zod';

export function webConfig(path: unknown) {
  const result = z.literal('/trpc').default('/trpc').safeParse(path);
  if (!result.success) throw new Error('Invalid VITE_API_PATH');
  return Object.freeze({ apiPath: result.data });
}
