-- Mixed-language turns retain stop words. Keep expressions identical to SearchService.
CREATE INDEX "TranscriptSegment_text_fts" ON "TranscriptSegment"
  USING GIN (to_tsvector('simple', text));
CREATE INDEX "MeetingItem_content_fts" ON "MeetingItem"
  USING GIN (to_tsvector('simple', title || ' ' || coalesce(description, '')));
