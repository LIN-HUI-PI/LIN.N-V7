-- NELUUN Little AI Studio v0.1: a child's own small AI.
-- Data minimisation: a name (same rules as a nickname), a colour id and a purpose id from fixed lists.
-- No free text, no images, no model output. Rows are removed with the child (FK cascade)
-- or earlier when the guardian clears the child's creations.
CREATE TABLE IF NOT EXISTS child_ai (
  child_id TEXT PRIMARY KEY REFERENCES children(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  color TEXT NOT NULL,
  purpose TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS child_ai_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  child_id TEXT NOT NULL REFERENCES children(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  color TEXT NOT NULL,
  purpose TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_child_ai_versions_child ON child_ai_versions(child_id);
