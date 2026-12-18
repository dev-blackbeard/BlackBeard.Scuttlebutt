-- Projects: one row each. `doc` is the whole drawing as one JSON document (src/shared/model.ts).
-- `version` rises by one on every save, so a save based on an old copy can be refused.
CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  doc TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX projects_updated_at ON projects (updated_at DESC);

-- Wrong guesses at the site password, counted per address in a time window (worker/gate.ts).
-- The address is stored only as a salted hash.
CREATE TABLE gate_attempts (
  who TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (who, window_start)
);
