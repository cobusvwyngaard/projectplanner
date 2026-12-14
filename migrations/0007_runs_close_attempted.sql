-- When the scheduled job last tried to close a run that had run out of time
-- and could not release its captures. Runs never tried come first, so a run
-- that keeps failing cannot crowd the others out of the 20 taken per call.
ALTER TABLE runs ADD COLUMN close_attempted_at TEXT;
