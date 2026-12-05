-- NELUUN V9.5: guardian action audit log + real purge of deleted child profiles.
-- Apply to the isolated V9.5 D1 after 0001-0004. Safe to run more than once.
-- Data minimisation: the log holds only the acting user id, an action name, an opaque child id,
-- the granted session minutes and a timestamp. No IP address, user agent, nickname or message text.
-- Rows are removed with the user (ON DELETE CASCADE) and pruned after 180 days by the application.
CREATE TABLE IF NOT EXISTS guardian_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  action TEXT NOT NULL,
  child_id TEXT,
  detail INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_guardian_audit_user ON guardian_audit(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_guardian_audit_time ON guardian_audit(created_at);

-- Child profiles deleted before this migration were only marked revoked. Purge them for real
-- (their sessions and entry codes first, then the profile row with its nickname and avatar).
DELETE FROM child_sessions WHERE child_id IN (SELECT id FROM children WHERE revoked_at IS NOT NULL);
DELETE FROM child_entry_codes WHERE child_id IN (SELECT id FROM children WHERE revoked_at IS NOT NULL);
DELETE FROM children WHERE revoked_at IS NOT NULL;
