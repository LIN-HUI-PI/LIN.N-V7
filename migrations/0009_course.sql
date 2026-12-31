-- LUÉN course: a copy of reviewed Studio content for the child site. Holds no personal data.
CREATE TABLE IF NOT EXISTS course_lessons (
  id TEXT PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL, sort INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS course_questions (
  id TEXT PRIMARY KEY, prompt TEXT NOT NULL, options_json TEXT NOT NULL,
  correct INTEGER NOT NULL, explanation TEXT NOT NULL DEFAULT '', hint TEXT NOT NULL DEFAULT '',
  sort INTEGER NOT NULL DEFAULT 0
);
