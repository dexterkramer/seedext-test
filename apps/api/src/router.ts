import { initTRPC } from '@trpc/server';
import { z } from 'zod';

const t = initTRPC.context<{ requestId: string }>().create({
  isDev: false,
  errorFormatter({ shape, ctx }) {
    return {
      code: shape.code,
      message: shape.data.code,
      data: { code: shape.data.code, httpStatus: shape.data.httpStatus, requestId: ctx?.requestId },
    };
  },
});
export const router = t.router({
  ping: t.procedure
    .input(z.strictObject({ message: z.literal('ping') }))
    .query(({ ctx }) => ({ message: 'pong', requestId: ctx.requestId })),
});
export type AppRouter = typeof router;
