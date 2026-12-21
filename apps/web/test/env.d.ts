import 'vitest';

declare module 'vitest' {
  interface ProvidedContext {
    apiBase: string;
    ids: Record<'week' | 'bilingual' | 'owner' | 'recipient' | 'foreign', string>;
  }
}
