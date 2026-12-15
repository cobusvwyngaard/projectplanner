-- The Lanes board (docs/board-redesign.md section 3). Doing is a stage a person
-- sets by hand, kept in its own column so the status CHECK (open or done) stays
-- as it is and no table is rebuilt. `rank` orders tasks inside a lane (null =
-- unranked). Both are task fields written through mutate() with events.
ALTER TABLE tasks ADD COLUMN doing_at TEXT NULL;
ALTER TABLE tasks ADD COLUMN rank REAL NULL;
