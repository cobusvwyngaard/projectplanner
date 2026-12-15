-- Wrong-code counts for the app lock (SPEC section 3, docs/architecture.md
-- "App lock"). One row per person. It is a throttle marker, not board data: it
-- is written outside mutate(), without events, like whats_new_seen and
-- push_devices. `failures` counts consecutive wrong codes; a right code deletes
-- the row. `locked_until` is set while the person must wait.
CREATE TABLE lock_attempts (
  user_id      TEXT PRIMARY KEY REFERENCES users(id),
  failures     INTEGER NOT NULL,
  locked_until TEXT
);
