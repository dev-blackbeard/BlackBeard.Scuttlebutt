-- The mark that a sample project was added is now kept for each sample, by its key
-- (src/shared/sample.ts). The one mark from before belongs to the first sample. A sample that
-- has no mark yet, such as the second one on a database that already exists, is added once the
-- next time the list is asked for.
-- The old table is left where it is, no longer written, so a Worker that is still the old
-- version while this is applied keeps working. A later migration can drop it.
CREATE TABLE samples_added (
  sample_key TEXT PRIMARY KEY,
  added_at TEXT NOT NULL
);
INSERT INTO samples_added (sample_key, added_at) SELECT 'tank-and-pump', added_at FROM sample_added;
