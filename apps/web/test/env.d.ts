import 'vitest';

declare module 'vitest' {
  interface ProvidedContext {
    apiBase: string;
  }
}
