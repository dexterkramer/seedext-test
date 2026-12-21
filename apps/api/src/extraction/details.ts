import { supportedModel } from '@seedext/config';
import type { RetryInput, Viewer } from '@seedext/contracts';
import { openAIProfile, simulation, type Database } from '@seedext/db';
import { z } from 'zod';
import { requireMeeting, DomainError } from '../authorization/access.js';
import { meetingWhere } from '../authorization/meeting.js';

// Read only the counters and model names needed for the reviewer projection.
const count = z.int().nonnegative();
const ledger = z.object({
  calls: count,
  retries: count,
  cacheHits: count,
  unsettled: count,
  inputTokens: count,
  outputTokens: count,
  reportedInputTokens: count,
  reportedOutputTokens: count,
  cachedInputTokens: count,
  history: z.array(z.object({ model: z.string(), estimated: z.boolean().optional() })).default([]),
});

export async function getExtractionDetails(db: Database, viewer: Viewer, input: RetryInput) {
  const { meetingId, runId, generation } = input;
  await requireMeeting(db, viewer, meetingId, 'readPrivate');
  const run = await db.extractionRun.findFirst({
    where: {
      id: runId,
      generation,
      meetingId,
      organizationId: viewer.organizationId,
      meeting: meetingWhere(viewer, 'readPrivate', meetingId),
      state: { in: ['COMPLETED', 'FAILED'] },
      model: { in: [simulation.model, openAIProfile.model] },
    },
    select: {
      model: true,
      startedAt: true,
      finishedAt: true,
      usage: true,
      _count: { select: { chunks: true } },
      items: {
        where: { organizationId: viewer.organizationId, meetingId },
        select: { kind: true },
      },
    },
  });
  if (!run) throw new DomainError('NOT_FOUND');
  const live = run.model === openAIProfile.model;
  const u = ledger.safeParse(run.usage).data;
  const actions = run.items.filter((item) => item.kind === 'ACTION').length;
  return {
    mode: live ? ('llm' as const) : ('simulated' as const),
    models:
      live && u
        ? [...new Set(u.history.map((h) => h.model).filter((m) => supportedModel.test(m)))]
        : [],
    durationMs:
      run.startedAt && run.finishedAt
        ? Math.max(0, run.finishedAt.getTime() - run.startedAt.getTime())
        : null,
    chunks: run._count.chunks,
    actions,
    decisions: run.items.length - actions,
    usage: u
      ? {
          calls: u.calls,
          retries: u.retries,
          cacheHits: u.cacheHits,
          unsettled: u.unsettled,
          // Never present a fallback estimate or an outstanding reservation as billed usage.
          inputTokens: live ? u.reportedInputTokens : u.inputTokens,
          outputTokens: live ? u.reportedOutputTokens : u.outputTokens,
          cachedInputTokens: u.cachedInputTokens,
          incomplete:
            u.unsettled > 0 ||
            (live && (u.history.length !== u.calls || u.history.some((h) => h.estimated))),
        }
      : null,
  };
}
