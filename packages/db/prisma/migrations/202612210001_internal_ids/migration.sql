-- Run offline. Keep the original importer namespace distinct from Meeting.source.
BEGIN;
LOCK TABLE "Organization", "User", "Meeting", "ExtractionRun" IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
  IF EXISTS (SELECT FROM "ExtractionRun" WHERE state IN ('PENDING','PROCESSING')) THEN
    RAISE EXCEPTION 'Finish active extractions before migrating identifiers';
  END IF;
END $$;

-- Existing ON UPDATE CASCADE constraints propagate keys to all relational references.
-- Only this transaction may remap the identifiers on otherwise immutable rows.
ALTER TABLE "TranscriptSegment" DISABLE TRIGGER immutable_segment;
ALTER TABLE "ItemRevision" DISABLE TRIGGER immutable_revision;
ALTER TABLE "AuditEvent" DISABLE TRIGGER immutable_audit;

ALTER TABLE "Organization" ADD COLUMN "externalId" TEXT,
  ADD COLUMN "sourceSystem" TEXT NOT NULL DEFAULT 'seedext';
UPDATE "Organization" SET "externalId" = id, id = gen_random_uuid()::text;
ALTER TABLE "Organization" ALTER COLUMN "externalId" SET NOT NULL,
  ALTER COLUMN "sourceSystem" DROP DEFAULT,
  ADD CHECK (id = (id::uuid)::text AND substr(id, 15, 1) = '4' AND substr(id, 20, 1) IN ('8','9','a','b'));
CREATE UNIQUE INDEX "Organization_sourceSystem_externalId_key"
  ON "Organization" ("sourceSystem", "externalId");

ALTER TABLE "User" ADD COLUMN "externalId" TEXT,
  ADD COLUMN "sourceSystem" TEXT NOT NULL DEFAULT 'seedext';
UPDATE "User" SET "externalId" = id, id = gen_random_uuid()::text;
ALTER TABLE "User" ALTER COLUMN "externalId" SET NOT NULL,
  ALTER COLUMN "sourceSystem" DROP DEFAULT,
  ADD CHECK (id = (id::uuid)::text AND substr(id, 15, 1) = '4' AND substr(id, 20, 1) IN ('8','9','a','b'));
CREATE UNIQUE INDEX "User_organizationId_sourceSystem_externalId_key"
  ON "User" ("organizationId", "sourceSystem", "externalId");

ALTER TABLE "Meeting" ADD COLUMN "externalId" TEXT,
  ADD COLUMN "sourceSystem" TEXT NOT NULL DEFAULT 'seedext';
UPDATE "Meeting" SET "externalId" = id, id = gen_random_uuid()::text;
ALTER TABLE "Meeting" ALTER COLUMN "externalId" SET NOT NULL,
  ALTER COLUMN "sourceSystem" DROP DEFAULT,
  ADD CHECK (id = (id::uuid)::text AND substr(id, 15, 1) = '4' AND substr(id, 20, 1) IN ('8','9','a','b'));
CREATE UNIQUE INDEX "Meeting_organizationId_sourceSystem_externalId_key"
  ON "Meeting" ("organizationId", "sourceSystem", "externalId");

-- Translate only structured references. Preserve free text, ordering and revision numbers.
UPDATE "AuditEvent" e SET "targetId" = u.id FROM "User" u
WHERE e."targetType" = 'USER' AND e."organizationId" = u."organizationId"
  AND e."targetId" = u."externalId";
UPDATE "ItemRevision" r SET snapshot = jsonb_set(snapshot, '{assignee,userId}', to_jsonb(u.id))
FROM "User" u WHERE r."organizationId" = u."organizationId"
  AND snapshot #>> '{assignee,userId}' = u."externalId";

CREATE FUNCTION pg_temp.remap_candidates(items jsonb, tenant text) RETURNS jsonb
LANGUAGE sql STABLE STRICT AS $$
  SELECT coalesce(jsonb_agg(
    CASE WHEN u.id IS NULL THEN value ELSE jsonb_set(value, '{assigneeUserId}', to_jsonb(u.id)) END
    ORDER BY ordinality), '[]'::jsonb)
  FROM jsonb_array_elements(items) WITH ORDINALITY
  LEFT JOIN "User" u ON u."organizationId" = tenant AND u."externalId" = value->>'assigneeUserId'
$$;
UPDATE "ExtractionRun" SET result = pg_temp.remap_candidates(result, "organizationId")
WHERE jsonb_typeof(result) = 'array';
UPDATE "ExtractionChunk" c SET candidates = pg_temp.remap_candidates(c.candidates, r."organizationId")
FROM "ExtractionRun" r WHERE r.id = c."runId" AND jsonb_typeof(c.candidates) = 'array';

ALTER TABLE "TranscriptSegment" ENABLE TRIGGER immutable_segment;
ALTER TABLE "ItemRevision" ENABLE TRIGGER immutable_revision;
ALTER TABLE "AuditEvent" ENABLE TRIGGER immutable_audit;
COMMIT;
