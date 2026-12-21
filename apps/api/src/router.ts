import { SearchService } from './search/service.js';
import { itemSearch, itemPage, transcriptSearch, transcriptPage } from '@seedext/contracts';
import { initTRPC, TRPCError } from '@trpc/server';
import type { Database } from '@seedext/db';
import {
  demoUser,
  colleague,
  viewerSchema,
  meetingInput,
  runStatus,
  retryInput,
  statusInput,
  meetingDetail,
  meetingSummary,
  transcriptSchema,
  updateInput,
  itemInput,
  reviewItem,
  revision,
  myAction,
  activityEvent,
  share,
  shareInput,
  type Viewer,
} from '@seedext/contracts';
import { listDemoUsers } from './auth/demo.js';
import { DomainError } from './authorization/access.js';
import { activity } from './audit/events.js';
import { requestExtraction, extractionStatus } from './extraction/service.js';
import { updateItem, myActions, revisions } from './items/service.js';
import { listShares, changeShare } from './shares/service.js';
import { colleagues, getMeeting, getTranscript, listMeetings } from './meetings/read.js';
import { z } from 'zod';

const t = initTRPC
  .context<{
    requestId: string;
    mode: 'simulated' | 'llm';
    db: Database;
    resolveViewer: () => Promise<Viewer | null>;
  }>()
  .create({
    isDev: false,
    errorFormatter({ shape, ctx }) {
      return {
        code: shape.code,
        message: shape.data.code,
        data: {
          code: shape.data.code,
          httpStatus: shape.data.httpStatus,
          requestId: ctx?.requestId,
        },
      };
    },
  });
const protectedProcedure = t.procedure.use(async ({ ctx, next }) => {
  // Keep request context available for safe errors even if identity lookup fails.
  const viewer = await ctx.resolveViewer();
  if (!viewer) throw new TRPCError({ code: 'UNAUTHORIZED' });
  const result = await next({ ctx: { viewer } });
  if (!result.ok && result.error.cause instanceof DomainError) {
    throw new TRPCError({ code: result.error.cause.code });
  }
  return result;
});

const shareMutation = (operation: 'grant' | 'revoke') =>
  protectedProcedure
    .input(shareInput)
    .output(z.strictObject({ changed: z.boolean() }))
    .mutation(({ ctx, input }) =>
      changeShare(ctx.db, ctx.viewer, input.meetingId, input.recipientId, operation),
    );

export const router = t.router({
  search: t.router({
    items: protectedProcedure
      .input(itemSearch)
      .output(itemPage)
      .query(({ ctx, input }) => new SearchService(ctx.db, ctx.viewer).items(input)),
    transcripts: protectedProcedure
      .input(transcriptSearch)
      .output(transcriptPage)
      .query(({ ctx, input }) => new SearchService(ctx.db, ctx.viewer).transcripts(input)),
  }),
  extraction: t.router({
    request: protectedProcedure
      .input(meetingInput)
      .output(runStatus)
      .mutation(({ ctx, input }) =>
        requestExtraction(ctx.db, ctx.viewer, input.meetingId, undefined, ctx.mode),
      ),
    retry: protectedProcedure
      .input(retryInput)
      .output(runStatus)
      .mutation(({ ctx, input }) =>
        requestExtraction(ctx.db, ctx.viewer, input.meetingId, input, ctx.mode),
      ),
    status: protectedProcedure
      .input(statusInput)
      .output(runStatus.nullable())
      .query(({ ctx, input }) =>
        extractionStatus(ctx.db, ctx.viewer, input.meetingId, input.runId),
      ),
  }),
  items: t.router({
    update: protectedProcedure
      .input(updateInput)
      .output(reviewItem)
      .mutation(({ ctx, input }) => updateItem(ctx.db, ctx.viewer, input)),
    revisions: protectedProcedure
      .input(itemInput)
      .output(revision.array())
      .query(({ ctx, input }) => revisions(ctx.db, ctx.viewer, input)),
    myActions: protectedProcedure
      .input(z.void())
      .output(myAction.array())
      .query(({ ctx }) => myActions(ctx.db, ctx.viewer)),
  }),
  shares: t.router({
    list: protectedProcedure
      .input(meetingInput)
      .output(share.array())
      .query(({ ctx, input }) => listShares(ctx.db, ctx.viewer, input.meetingId)),
    grant: shareMutation('grant'),
    revoke: shareMutation('revoke'),
  }),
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
    colleagues: protectedProcedure
      .input(meetingInput)
      .output(colleague.array())
      .query(({ ctx, input }) => colleagues(ctx.db, ctx.viewer, input.meetingId)),
    activity: protectedProcedure
      .input(meetingInput)
      .output(activityEvent.array())
      .query(({ ctx, input }) => activity(ctx.db, ctx.viewer, input.meetingId)),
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
