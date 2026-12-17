-- V9.6 child-AI architecture. Nothing here turns MiNi N. AI on: the global switch is locked OFF in code.
-- 1) The parent's "allow my child to use AI" setting (current state, per child).
CREATE TABLE IF NOT EXISTS child_ai_allow (
  child_id TEXT PRIMARY KEY REFERENCES children(id) ON DELETE CASCADE,
  guardian_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  version TEXT NOT NULL,                 -- explanation version the parent confirmed
  safety_policy_version TEXT NOT NULL,   -- safety policy in force when it was last switched
  allowed INTEGER NOT NULL CHECK (allowed IN (0,1)),
  confirmed_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_child_ai_allow_guardian ON child_ai_allow(guardian_user_id);

-- 2) Append-only history of every ON/OFF: who, which child, which state, when, which explanation and safety policy.
CREATE TABLE IF NOT EXISTS child_ai_allow_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  guardian_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  child_id TEXT NOT NULL REFERENCES children(id) ON DELETE CASCADE,
  allowed INTEGER NOT NULL CHECK (allowed IN (0,1)),
  explanation_version TEXT NOT NULL,
  safety_policy_version TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_child_ai_allow_events_child ON child_ai_allow_events(child_id, id);

-- 3) Technical record of each child AI request, for safety investigations. Metadata only: NO question text,
--    NO answer text, no name. Pruned after 90 days.
CREATE TABLE IF NOT EXISTS child_ai_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  child_id TEXT NOT NULL REFERENCES children(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  safety_policy_version TEXT NOT NULL,
  input_check TEXT NOT NULL,             -- pass | blocked | na
  output_check TEXT NOT NULL,            -- pass | rewritten | blocked | na
  outcome TEXT NOT NULL,                 -- ok | careful | safe_reply | blocked_output | error
  input_level INTEGER,                   -- 1 | 2 | 3 (the level the input safety layer assigned; no text)
  pii_redacted INTEGER NOT NULL DEFAULT 0, -- 1 if personal data was masked before sending; a flag only
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_child_ai_log_child ON child_ai_log(child_id, id);

-- 4) Parent reports about a specific AI answer. The parent points at a log entry (time) and writes a short note.
CREATE TABLE IF NOT EXISTS ai_answer_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  guardian_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  child_id TEXT NOT NULL REFERENCES children(id) ON DELETE CASCADE,
  log_id INTEGER REFERENCES child_ai_log(id) ON DELETE SET NULL,
  category TEXT NOT NULL CHECK (category IN ('inaccurate','inappropriate','unsafe','privacy','other')),
  note TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','reviewing','closed')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ai_answer_reports_status ON ai_answer_reports(status, id);

-- 5) Child-AI request counter per child per day (a number only). Cascades with the child. The site-wide counter reuses ai_spend.
CREATE TABLE IF NOT EXISTS child_ai_usage (
  day TEXT NOT NULL,
  child_id TEXT NOT NULL REFERENCES children(id) ON DELETE CASCADE,
  n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, child_id)
);
