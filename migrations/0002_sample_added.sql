-- Remembers that the sample project was added once, so deleting it keeps it gone.
-- One row at most. "Add the sample project" in the app is how it comes back.
CREATE TABLE sample_added (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  added_at TEXT NOT NULL
);
