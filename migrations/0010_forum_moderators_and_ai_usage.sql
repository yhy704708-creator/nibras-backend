CREATE TABLE IF NOT EXISTS forum_moderators (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL,
  assigned_by TEXT NOT NULL,
  permissions TEXT NOT NULL,
  scope TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_forum_moderators_student ON forum_moderators (student_id);

CREATE TABLE IF NOT EXISTS ai_usage (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL,
  model_id TEXT NOT NULL,
  tokens_used INTEGER NOT NULL,
  request_count INTEGER DEFAULT 1,
  month_year TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ai_usage_student ON ai_usage (student_id, month_year);
