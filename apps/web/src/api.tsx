import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createTRPCClient, httpLink } from '@trpc/client';
import { createTRPCContext } from '@trpc/tanstack-react-query';
import { useLayoutEffect, useState, type ReactNode } from 'react';
import type { AppRouter } from '../../api/src/router';
import { webConfig } from './config';

const { TRPCProvider, useTRPC } = createTRPCContext<AppRouter, { keyPrefix: true }>();
export { useTRPC };
export const cancellable = { trpc: { abortOnUnmount: true } };
const { apiPath } = webConfig(import.meta.env.VITE_API_PATH);

export function createSession(userId?: string) {
  const lifetime = new AbortController();
  const cache = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } },
  });
  const client = createTRPCClient<AppRouter>({
    links: [
      httpLink({
        url: apiPath,
        headers: () => (userId ? { 'x-demo-user-id': userId } : {}),
        fetch: (url, init) => {
          const signals = [lifetime.signal, AbortSignal.timeout(10000)];
          if (init?.signal) signals.push(init.signal);
          return fetch(url, { ...init, signal: AbortSignal.any(signals), cache: 'no-store' });
        },
      }),
    ],
  });
  return {
    cache,
    client,
    dispose() {
      lifetime.abort();
      void cache.cancelQueries();
      cache.clear();
    },
  };
}

// Mount a fresh provider per identity. Late mutations cannot write into another viewer's cache.
export function Session({ userId, children }: { userId?: string; children: ReactNode }) {
  const [session] = useState(() => createSession(userId));
  useLayoutEffect(() => session.dispose, [session]);
  return (
    <QueryClientProvider client={session.cache}>
      <TRPCProvider
        trpcClient={session.client}
        queryClient={session.cache}
        keyPrefix={userId ?? 'directory'}
      >
        {children}
      </TRPCProvider>
    </QueryClientProvider>
  );
}
