-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('ADMIN', 'MEMBER');

-- CreateEnum
CREATE TYPE "MeetingSource" AS ENUM ('ASSISTANT', 'IMPORT');

-- CreateEnum
CREATE TYPE "ShareOrigin" AS ENUM ('IMPORTED', 'USER');

-- CreateEnum
CREATE TYPE "RunState" AS ENUM ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "ItemKind" AS ENUM ('ACTION', 'DECISION');

-- CreateEnum
CREATE TYPE "ReviewState" AS ENUM ('DRAFT', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "ActionStatus" AS ENUM ('OPEN', 'DONE');

-- CreateEnum
CREATE TYPE "ActorType" AS ENUM ('USER', 'AI', 'SYSTEM');

-- CreateTable
CREATE TABLE "Organization" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sector" TEXT NOT NULL,

    CONSTRAINT "Organization_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "role" "Role" NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Meeting" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "startedAt" TIMESTAMPTZ(3) NOT NULL,
    "durationMinutes" INTEGER NOT NULL,
    "language" TEXT NOT NULL,
    "source" "MeetingSource" NOT NULL,
    "transcriptHash" TEXT NOT NULL,

    CONSTRAINT "Meeting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MeetingParticipant" (
    "organizationId" TEXT NOT NULL,
    "meetingId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,

    CONSTRAINT "MeetingParticipant_pkey" PRIMARY KEY ("meetingId","userId")
);

-- CreateTable
CREATE TABLE "ExternalParticipant" (
    "meetingId" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "company" TEXT,
    "title" TEXT,

    CONSTRAINT "ExternalParticipant_pkey" PRIMARY KEY ("meetingId","id")
);

-- CreateTable
CREATE TABLE "TranscriptSegment" (
    "meetingId" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "speaker" TEXT NOT NULL,
    "userId" TEXT,
    "externalId" TEXT,
    "text" TEXT NOT NULL,
    "start" DOUBLE PRECISION NOT NULL,
    "end" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "TranscriptSegment_pkey" PRIMARY KEY ("meetingId","id")
);

-- CreateTable
CREATE TABLE "MeetingShare" (
    "organizationId" TEXT NOT NULL,
    "meetingId" TEXT NOT NULL,
    "recipientId" TEXT NOT NULL,
    "origin" "ShareOrigin" NOT NULL,
    "grantedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MeetingShare_pkey" PRIMARY KEY ("meetingId","recipientId")
);

-- CreateTable
CREATE TABLE "ExtractionRun" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "meetingId" TEXT NOT NULL,
    "requesterId" TEXT NOT NULL,
    "state" "RunState" NOT NULL DEFAULT 'PENDING',
    "progress" INTEGER NOT NULL DEFAULT 0,
    "workflowId" TEXT,
    "generation" INTEGER NOT NULL DEFAULT 1,
    "transcriptHash" TEXT NOT NULL,
    "promptVersion" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "configVersion" TEXT NOT NULL,
    "budget" JSONB NOT NULL,
    "usage" JSONB NOT NULL DEFAULT '{}',
    "result" JSONB,
    "errorCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "ExtractionRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExtractionChunk" (
    "runId" TEXT NOT NULL,
    "meetingId" TEXT NOT NULL,
    "chunkIndex" INTEGER NOT NULL,
    "firstSegmentId" TEXT NOT NULL,
    "lastSegmentId" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "candidates" JSONB NOT NULL,
    "model" TEXT NOT NULL,
    "promptVersion" TEXT NOT NULL,
    "configVersion" TEXT NOT NULL,
    "usage" JSONB NOT NULL,

    CONSTRAINT "ExtractionChunk_pkey" PRIMARY KEY ("runId","chunkIndex")
);

-- CreateTable
CREATE TABLE "MeetingItem" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "meetingId" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "kind" "ItemKind" NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "assigneeUserId" TEXT,
    "assigneeLabel" TEXT,
    "dueDate" DATE,
    "reviewState" "ReviewState" NOT NULL DEFAULT 'DRAFT',
    "actionStatus" "ActionStatus",
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MeetingItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ItemSource" (
    "meetingId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "segmentId" TEXT NOT NULL,

    CONSTRAINT "ItemSource_pkey" PRIMARY KEY ("itemId","segmentId")
);

-- CreateTable
CREATE TABLE "ItemRevision" (
    "organizationId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "actorId" TEXT,
    "origin" "ActorType" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ItemRevision_pkey" PRIMARY KEY ("itemId","version")
);

-- CreateTable
CREATE TABLE "AuditEvent" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "meetingId" TEXT NOT NULL,
    "actorType" "ActorType" NOT NULL,
    "actorId" TEXT,
    "eventType" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_organizationId_id_key" ON "User"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Meeting_organizationId_id_key" ON "Meeting"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "TranscriptSegment_meetingId_position_key" ON "TranscriptSegment"("meetingId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "ExtractionRun_workflowId_key" ON "ExtractionRun"("workflowId");

-- CreateIndex
CREATE UNIQUE INDEX "ExtractionRun_meetingId_id_key" ON "ExtractionRun"("meetingId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "MeetingItem_meetingId_id_key" ON "MeetingItem"("meetingId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "MeetingItem_organizationId_id_key" ON "MeetingItem"("organizationId", "id");

-- CreateIndex
CREATE INDEX "AuditEvent_meetingId_createdAt_idx" ON "AuditEvent"("meetingId", "createdAt");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Meeting" ADD CONSTRAINT "Meeting_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Meeting" ADD CONSTRAINT "Meeting_organizationId_ownerId_fkey" FOREIGN KEY ("organizationId", "ownerId") REFERENCES "User"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeetingParticipant" ADD CONSTRAINT "MeetingParticipant_organizationId_meetingId_fkey" FOREIGN KEY ("organizationId", "meetingId") REFERENCES "Meeting"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeetingParticipant" ADD CONSTRAINT "MeetingParticipant_organizationId_userId_fkey" FOREIGN KEY ("organizationId", "userId") REFERENCES "User"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExternalParticipant" ADD CONSTRAINT "ExternalParticipant_meetingId_fkey" FOREIGN KEY ("meetingId") REFERENCES "Meeting"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TranscriptSegment" ADD CONSTRAINT "TranscriptSegment_meetingId_fkey" FOREIGN KEY ("meetingId") REFERENCES "Meeting"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TranscriptSegment" ADD CONSTRAINT "TranscriptSegment_meetingId_userId_fkey" FOREIGN KEY ("meetingId", "userId") REFERENCES "MeetingParticipant"("meetingId", "userId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TranscriptSegment" ADD CONSTRAINT "TranscriptSegment_meetingId_externalId_fkey" FOREIGN KEY ("meetingId", "externalId") REFERENCES "ExternalParticipant"("meetingId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeetingShare" ADD CONSTRAINT "MeetingShare_organizationId_meetingId_fkey" FOREIGN KEY ("organizationId", "meetingId") REFERENCES "Meeting"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeetingShare" ADD CONSTRAINT "MeetingShare_organizationId_recipientId_fkey" FOREIGN KEY ("organizationId", "recipientId") REFERENCES "User"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeetingShare" ADD CONSTRAINT "MeetingShare_organizationId_grantedById_fkey" FOREIGN KEY ("organizationId", "grantedById") REFERENCES "User"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExtractionRun" ADD CONSTRAINT "ExtractionRun_organizationId_meetingId_fkey" FOREIGN KEY ("organizationId", "meetingId") REFERENCES "Meeting"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExtractionRun" ADD CONSTRAINT "ExtractionRun_organizationId_requesterId_fkey" FOREIGN KEY ("organizationId", "requesterId") REFERENCES "User"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExtractionChunk" ADD CONSTRAINT "ExtractionChunk_meetingId_runId_fkey" FOREIGN KEY ("meetingId", "runId") REFERENCES "ExtractionRun"("meetingId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExtractionChunk" ADD CONSTRAINT "ExtractionChunk_meetingId_firstSegmentId_fkey" FOREIGN KEY ("meetingId", "firstSegmentId") REFERENCES "TranscriptSegment"("meetingId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExtractionChunk" ADD CONSTRAINT "ExtractionChunk_meetingId_lastSegmentId_fkey" FOREIGN KEY ("meetingId", "lastSegmentId") REFERENCES "TranscriptSegment"("meetingId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeetingItem" ADD CONSTRAINT "MeetingItem_organizationId_meetingId_fkey" FOREIGN KEY ("organizationId", "meetingId") REFERENCES "Meeting"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeetingItem" ADD CONSTRAINT "MeetingItem_meetingId_runId_fkey" FOREIGN KEY ("meetingId", "runId") REFERENCES "ExtractionRun"("meetingId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeetingItem" ADD CONSTRAINT "MeetingItem_organizationId_assigneeUserId_fkey" FOREIGN KEY ("organizationId", "assigneeUserId") REFERENCES "User"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ItemSource" ADD CONSTRAINT "ItemSource_meetingId_itemId_fkey" FOREIGN KEY ("meetingId", "itemId") REFERENCES "MeetingItem"("meetingId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ItemSource" ADD CONSTRAINT "ItemSource_meetingId_segmentId_fkey" FOREIGN KEY ("meetingId", "segmentId") REFERENCES "TranscriptSegment"("meetingId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ItemRevision" ADD CONSTRAINT "ItemRevision_organizationId_itemId_fkey" FOREIGN KEY ("organizationId", "itemId") REFERENCES "MeetingItem"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ItemRevision" ADD CONSTRAINT "ItemRevision_organizationId_actorId_fkey" FOREIGN KEY ("organizationId", "actorId") REFERENCES "User"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_organizationId_meetingId_fkey" FOREIGN KEY ("organizationId", "meetingId") REFERENCES "Meeting"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_organizationId_actorId_fkey" FOREIGN KEY ("organizationId", "actorId") REFERENCES "User"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Cross-column and partial constraints beyond the Prisma model.
CREATE UNIQUE INDEX "one_active_run" ON "ExtractionRun" ("meetingId")
  WHERE state IN ('PENDING','PROCESSING');
ALTER TABLE "ExtractionRun" ADD CHECK (generation > 0 AND progress BETWEEN 0 AND 100);
ALTER TABLE "ExtractionChunk" ADD CHECK ("chunkIndex" >= 0);
ALTER TABLE "Meeting" ADD CHECK ("durationMinutes" > 0);
ALTER TABLE "TranscriptSegment" ADD CHECK (
  position > 0 AND "start" >= 0 AND "end" > "start" AND num_nonnulls("userId","externalId") <= 1
);
ALTER TABLE "MeetingShare" ADD CHECK ((origin = 'IMPORTED') = ("grantedById" IS NULL));
ALTER TABLE "MeetingItem" ADD CHECK (version > 0 AND (
  (kind = 'ACTION' AND "actionStatus" IS NOT NULL) OR
  (kind = 'DECISION' AND num_nonnulls("actionStatus","assigneeUserId","assigneeLabel","dueDate") = 0)
));
ALTER TABLE "ItemRevision" ADD CHECK (version > 0);

CREATE FUNCTION reject_history_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Immutable record' USING ERRCODE = '23514';
END;
$$;
CREATE TRIGGER immutable_segment BEFORE UPDATE OR DELETE ON "TranscriptSegment"
  FOR EACH ROW EXECUTE FUNCTION reject_history_change();
CREATE TRIGGER immutable_hash BEFORE UPDATE OF "transcriptHash" ON "Meeting"
  FOR EACH ROW WHEN (OLD."transcriptHash" IS DISTINCT FROM NEW."transcriptHash")
  EXECUTE FUNCTION reject_history_change();
CREATE TRIGGER immutable_revision BEFORE UPDATE OR DELETE ON "ItemRevision"
  FOR EACH ROW EXECUTE FUNCTION reject_history_change();
CREATE TRIGGER immutable_audit BEFORE UPDATE OR DELETE ON "AuditEvent"
  FOR EACH ROW EXECUTE FUNCTION reject_history_change();
