-- Feedback on the planner itself (docs/testing-findings.md item 8). It is kept
-- apart from captures: it never reaches the Inbox, the change feed's capture
-- rows or Claude. Audio lives in R2 under feedback/. `text` holds what was
-- typed, or the transcript of a voice note once it is done.
CREATE TABLE feedback (
  id                  TEXT PRIMARY KEY,
  author_user_id      TEXT NOT NULL REFERENCES users(id),
  kind                TEXT NOT NULL CHECK (kind IN ('text','voice')),
  text                TEXT,
  audio_key           TEXT,
  audio_mime          TEXT,
  audio_bytes         INTEGER,
  transcript_status   TEXT NOT NULL CHECK (transcript_status IN ('none','pending','done','failed')),
  -- Retry bookkeeping, as on captures: a lease so the upload request and the
  -- cron never transcribe the same note at once, and an attempt counter.
  transcribe_attempts INTEGER NOT NULL DEFAULT 0,
  transcribe_next_at  TEXT,
  -- A route such as /board or /list, never the contents of an item.
  page                TEXT NOT NULL,
  status              TEXT NOT NULL CHECK (status IN ('new','in_repo','done')),
  handled_note        TEXT,
  handled_at          TEXT,
  created_at          TEXT NOT NULL
);

CREATE INDEX feedback_status ON feedback(status, created_at);
CREATE INDEX feedback_transcript ON feedback(transcript_status, transcribe_next_at);
