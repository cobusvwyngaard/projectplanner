-- The newest "What's new" entry each person has seen (docs/testing-findings.md
-- item 11). One row per person. It is a per-person marker, not board data: it
-- is written outside mutate(), without events, like push_devices. The id is an
-- entry id from src/shared/whats-new.ts.
CREATE TABLE whats_new_seen (
  user_id   TEXT PRIMARY KEY REFERENCES users(id),
  entry_id  TEXT NOT NULL,
  seen_at   TEXT NOT NULL
);
