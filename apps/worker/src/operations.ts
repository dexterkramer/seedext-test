import type { Database } from '@seedext/db';
import { operations, type Metrics } from '@seedext/observability';
import type { Broker } from './messaging/broker.js';

// One aggregate over the durable projection. Restarts, duplicate events and
// concurrent workers cannot double count. No prompts or result rows leave SQL.
export async function collectJobs(db: Database, metrics: Metrics) {
  const [totals] = await db.$queryRaw<Record<string, bigint | null>[]>`
 SELECT
   (SELECT count(*) FROM "OutboxMessage" WHERE "publishedAt" IS NULL) AS outbox_pending,
   count(*) FILTER (WHERE state='PENDING') AS pending,
   count(*) FILTER (WHERE state='PROCESSING') AS processing,
   count(*) FILTER (WHERE state='COMPLETED') AS completed,
   count(*) FILTER (WHERE state='FAILED') AS failed,
   count(*) FILTER (WHERE "errorCode"='BUDGET_EXHAUSTED') AS budget_exhausted,
   sum(generation-1) AS explicit_retries,
   sum((usage->>'calls')::int) AS calls,
   sum((usage->>'unsettled')::int) AS unsettled,
   sum((usage->>'retries')::int) AS retries,
   sum((usage->>'cacheHits')::int) AS chunk_cache_hits,
   sum((usage->>'escalations')::int) AS escalations,
   sum((usage->>'retrievalCalls')::int) AS retrieval_calls,
   sum((usage->>'retrievedTokens')::int) AS retrieved_tokens,
   sum((usage->>'inputTokens')::int) AS charged_input_tokens,
   sum((usage->>'outputTokens')::int) AS charged_output_tokens,
   sum((usage->>'reportedInputTokens')::int) AS reported_input_tokens,
   sum((usage->>'reportedOutputTokens')::int) AS reported_output_tokens,
   sum((usage->>'cachedInputTokens')::int) AS cached_input_tokens,
   sum(jsonb_array_length(jsonb_path_query_array(usage,'$.history[*] ? (@.reason == "schema")'))) AS schema_calls,
   sum(jsonb_array_length(jsonb_path_query_array(usage,'$.history[*] ? (@.reason == "conflict")'))) AS conflict_calls
 FROM "ExtractionRun"`;
  for (const [measure, value] of Object.entries(totals!))
    metrics.snapshot.set({ measure }, Number(value ?? 0));
}

export function workerOperations(
  metrics: Metrics,
  db: Database,
  broker: () => Broker | undefined,
  temporal: () => Promise<unknown>,
) {
  return operations(metrics, {
    postgres: () => collectJobs(db, metrics),
    rabbitmq: async () => {
      const active = broker();
      if (!active || active.closed.aborted) throw new Error('Disconnected');
      const { consumerCount, messageCount } = await active.channel.checkQueue(active.queue);
      metrics.snapshot.set({ measure: 'queue_ready' }, messageCount);
      if (!consumerCount) throw new Error('No consumer');
    },
    temporal,
  });
}
