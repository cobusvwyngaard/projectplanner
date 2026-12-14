-- Browsers that have switched push notifications on (docs/testing-findings.md
-- item 9). One row per browser or home-screen app. The endpoint and the two
-- keys are the browser's own address for push messages: they are written when
-- a person registers a device and are never returned by any API or logged.
-- user_agent_class is a coarse word, never the raw user agent.
CREATE TABLE push_devices (
  id                TEXT PRIMARY KEY,
  user_id           TEXT NOT NULL REFERENCES users(id),
  endpoint          TEXT NOT NULL UNIQUE,
  p256dh            TEXT NOT NULL,
  auth              TEXT NOT NULL,
  user_agent_class  TEXT NOT NULL CHECK (user_agent_class IN ('ios','android','desktop','other')),
  created_at        TEXT NOT NULL,
  last_ok_at        TEXT
);

CREATE INDEX push_devices_user ON push_devices(user_id, created_at);
