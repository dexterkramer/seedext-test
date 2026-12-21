-- A manual draft has no extraction run. Existing run references remain intact.
ALTER TABLE "MeetingItem" ALTER COLUMN "runId" DROP NOT NULL;
