import { initTRPC, TRPCError } from '@trpc/server';
import type { Database } from '@seedext/db';
import {
  demoUser,
  viewerSchema,
  meetingInput,
  meetingDetail,
  meetingSummary,
  transcriptSchema,
  type Viewer,
} from '@seedext/contracts';
import { listDemoUsers } from './auth/demo.js';
import { getMeeting, getTranscript, listMeetings } from './meetings/read.js';
import { z } from 'zod';

const t = initTRPC.context<{ requestId: string; db: Database; viewer: Viewer | null }>().create({
  isDev: false,
  errorFormatter({ shape, ctx }) {
    return {
      code: shape.code,
      message: shape.data.code,
      data: { code: shape.data.code, httpStatus: shape.data.httpStatus, requestId: ctx?.requestId },
    };
  },
});
const protectedProcedure = t.procedure.use(({ ctx, next }) => {
  if (!ctx.viewer) throw new TRPCError({ code: 'UNAUTHORIZED' });
  return next({ ctx: { viewer: ctx.viewer } });
});

export const router = t.router({
  demo: t.router({
    listUsers: t.procedure
      .input(z.void())
      .output(demoUser.array())
      .query(({ ctx }) => listDemoUsers(ctx.db)),
  }),
  viewer: t.router({
    me: protectedProcedure
      .input(z.void())
      .output(viewerSchema)
      .query(({ ctx }) => ctx.viewer),
  }),
  meetings: t.router({
    list: protectedProcedure
      .input(z.void())
      .output(meetingSummary.array())
      .query(({ ctx }) => listMeetings(ctx.db, ctx.viewer)),
    get: protectedProcedure
      .input(meetingInput)
      .output(meetingDetail)
      .query(async ({ ctx, input }) => {
        const meeting = await getMeeting(ctx.db, ctx.viewer, input.meetingId);
        if (!meeting) throw new TRPCError({ code: 'NOT_FOUND' });
        return meeting;
      }),
    transcript: protectedProcedure
      .input(meetingInput)
      .output(transcriptSchema)
      .query(async ({ ctx, input }) => {
        const result = await getTranscript(ctx.db, ctx.viewer, input.meetingId);
        if (typeof result === 'string') throw new TRPCError({ code: result });
        return result;
      }),
  }),
  ping: t.procedure
    .input(z.strictObject({ message: z.literal('ping') }))
    .query(({ ctx }) => ({ message: 'pong', requestId: ctx.requestId })),
});
export type AppRouter = typeof router;
