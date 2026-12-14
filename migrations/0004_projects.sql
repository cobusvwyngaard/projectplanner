-- Projects (docs/testing-findings.md, item 7).
--
-- A project is a grouping, like a label: it has a name and a colour, and a task
-- belongs to at most one project. Unlike a label it can also carry a
-- description and a due date. Like every other row it is never deleted, only
-- archived; the tasks of an archived project keep it.
--
-- Every task that exists today belongs to no project, so the new column starts
-- as NULL for all of them.

CREATE TABLE projects (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  colour_hex  TEXT NOT NULL CHECK (colour_hex GLOB '#[0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f]'),
  description TEXT,
  due_date    TEXT CHECK (due_date IS NULL OR due_date GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'),
  sort_order  INTEGER NOT NULL DEFAULT 0,
  archived_at TEXT,
  created_at  TEXT NOT NULL
);

ALTER TABLE tasks ADD COLUMN project_id TEXT REFERENCES projects(id);
CREATE INDEX tasks_project ON tasks(project_id);
