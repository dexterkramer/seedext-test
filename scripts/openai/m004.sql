\set ON_ERROR_STOP on
\pset pager off
\x on
BEGIN READ ONLY;
SELECT r.id, r.state, r."errorCode", r.generation,
       r.model AS profile, r.usage->>'model' AS model,
       r."finishedAt" - r."startedAt" AS duration,
       (SELECT count(*) FROM "ExtractionChunk" c WHERE c."runId"=r.id) AS chunks,
       (SELECT count(*) FROM "MeetingItem" i WHERE i."runId"=r.id AND i.kind='ACTION') AS actions,
       (SELECT count(*) FROM "MeetingItem" i WHERE i."runId"=r.id AND i.kind='DECISION') AS decisions,
       r.usage->>'calls' AS calls, r.usage->>'retries' AS retries,
       r.usage->>'cacheHits' AS reused_chunks, r.usage->>'unsettled' AS unsettled,
       r.usage->>'inputTokens' AS budget_input, r.usage->>'outputTokens' AS budget_output,
       r.usage->>'reportedInputTokens' AS reported_input,
       r.usage->>'cachedInputTokens' AS cached_input,
       r.usage->>'reportedOutputTokens' AS reported_output,
       (r.usage->>'reportedInputTokens')::bigint + (r.usage->>'reportedOutputTokens')::bigint AS reported_total
FROM "ExtractionRun" r JOIN "Meeting" m ON m.id = r."meetingId"
JOIN "Organization" o ON o.id = m."organizationId"
WHERE o."sourceSystem" = 'seedext' AND o."externalId" = 'org-tilleul'
  AND m."sourceSystem" = 'seedext' AND m."externalId" = 'm-004' ORDER BY r."createdAt" DESC;
\x off
SELECT r.id, h.n AS call, h.item->>'model' AS model, h.item->>'reason' AS reason,
       (h.item->>'index')::int + 1 AS block, h.item->>'status' AS status,
       h.item->>'rejection' AS rejection, h.item->'droppedDates' AS dropped_dates,
       h.item->>'estimated' AS estimated,
       h.item->>'inputTokens' AS input, h.item->>'cachedInputTokens' AS cached,
       h.item->>'outputTokens' AS output, h.item->>'elapsedMs' AS ms
FROM "ExtractionRun" r CROSS JOIN LATERAL
jsonb_array_elements(r.usage->'history') WITH ORDINALITY AS h(item,n)
JOIN "Meeting" m ON m.id = r."meetingId"
JOIN "Organization" o ON o.id = m."organizationId"
WHERE o."sourceSystem" = 'seedext' AND o."externalId" = 'org-tilleul'
  AND m."sourceSystem" = 'seedext' AND m."externalId" = 'm-004' ORDER BY r."createdAt" DESC, h.n;
COMMIT;
