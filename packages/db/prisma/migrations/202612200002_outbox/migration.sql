CREATE TABLE "OutboxMessage" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "runId" TEXT NOT NULL REFERENCES "ExtractionRun" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "generation" INTEGER NOT NULL CHECK ("generation" > 0),
    "correlationId" UUID NOT NULL,
    "eventType" TEXT NOT NULL DEFAULT 'extraction.requested' CHECK ("eventType" = 'extraction.requested'),
    "attempts" INTEGER NOT NULL DEFAULT 0 CHECK ("attempts" >= 0),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publishedAt" TIMESTAMP(3),
    CHECK ("runId" = ("runId"::uuid)::text)
);

CREATE UNIQUE INDEX "OutboxMessage_runId_generation_eventType_key"
    ON "OutboxMessage" ("runId", "generation", "eventType");
CREATE INDEX "OutboxMessage_publishedAt_createdAt_idx"
    ON "OutboxMessage" ("publishedAt", "createdAt");
