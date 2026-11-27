-- Al-Nibras schema, matching the tables the existing frontend already expects.
-- Column names and defaults are kept identical on purpose so the UI does not
-- have to change while the data layer moves from raw SQL to a real API.

CREATE TABLE IF NOT EXISTS platform_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS students (
  id TEXT PRIMARY KEY,
  full_name TEXT NOT NULL,
  gender TEXT NOT NULL,
  phone TEXT UNIQUE NOT NULL,
  parent_phone TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  attendance_type TEXT NOT NULL,
  stage_id TEXT NOT NULL,
  grade_id TEXT NOT NULL,
  avatar_url TEXT,
  avatar_meta TEXT,
  bio TEXT,
  account_status TEXT NOT NULL DEFAULT 'pending_approval',
  subscription_paid INTEGER DEFAULT 0,
  payment_method TEXT,
  payment_reference TEXT,
  privacy_settings TEXT,
  student_plan TEXT,
  joined_at TEXT NOT NULL,
  last_active_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_students_grade ON students (grade_id);
CREATE INDEX IF NOT EXISTS idx_students_status ON students (account_status);

CREATE TABLE IF NOT EXISTS session_slots (
  id TEXT PRIMARY KEY,
  grade_id TEXT NOT NULL,
  day_id TEXT NOT NULL,
  day_label TEXT NOT NULL,
  time_label TEXT NOT NULL,
  location_label TEXT NOT NULL,
  session_title TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_session_slots_grade ON session_slots (grade_id);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  grade_id TEXT NOT NULL,
  order_number INTEGER NOT NULL,
  title TEXT NOT NULL,
  date_text TEXT NOT NULL,
  branch TEXT NOT NULL,
  pdf_title TEXT,
  pdf_url TEXT,
  pdf_meta TEXT,
  lesson_summary TEXT,
  key_rules TEXT,
  electronic_drills_count INTEGER DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_grade_order ON sessions (grade_id, order_number);

CREATE TABLE IF NOT EXISTS student_session_progress (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'completed',
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_session_progress ON student_session_progress (student_id, session_id);

CREATE TABLE IF NOT EXISTS assignments (
  id TEXT PRIMARY KEY,
  grade_id TEXT NOT NULL,
  lesson_title TEXT NOT NULL,
  title TEXT NOT NULL,
  branch TEXT NOT NULL,
  due_date_text TEXT NOT NULL,
  suggested_duration_minutes INTEGER DEFAULT 30,
  questions_json TEXT NOT NULL,
  file_url TEXT,
  file_meta TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_assignments_grade ON assignments (grade_id);

CREATE TABLE IF NOT EXISTS student_assignments (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL,
  assignment_id TEXT NOT NULL,
  status TEXT NOT NULL,
  score_percent INTEGER,
  score_text TEXT,
  submitted_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_student_assignment ON student_assignments (student_id, assignment_id);

CREATE TABLE IF NOT EXISTS exams (
  id TEXT PRIMARY KEY,
  grade_id TEXT NOT NULL,
  session_number INTEGER,
  title TEXT NOT NULL,
  branch TEXT NOT NULL,
  is_cumulative INTEGER DEFAULT 0,
  duration_minutes INTEGER DEFAULT 25,
  scheduled_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'available',
  questions_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_exams_grade ON exams (grade_id);

CREATE TABLE IF NOT EXISTS exam_results (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL,
  exam_id TEXT NOT NULL,
  score_count INTEGER NOT NULL,
  total_count INTEGER NOT NULL,
  score_percent INTEGER NOT NULL,
  score_label TEXT NOT NULL,
  submitted_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_exam_result ON exam_results (student_id, exam_id);

CREATE TABLE IF NOT EXISTS trainings (
  id TEXT PRIMARY KEY,
  grade_id TEXT NOT NULL,
  order_index INTEGER NOT NULL,
  node_type TEXT NOT NULL,
  title TEXT NOT NULL,
  subtitle TEXT,
  branch TEXT NOT NULL,
  questions_count INTEGER DEFAULT 100,
  questions_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_trainings_grade_order ON trainings (grade_id, order_index);

CREATE TABLE IF NOT EXISTS student_training_progress (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL,
  training_id TEXT NOT NULL,
  status TEXT NOT NULL,
  completed_questions_count INTEGER DEFAULT 0,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_training_progress ON student_training_progress (student_id, training_id);

CREATE TABLE IF NOT EXISTS attendance_records (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL,
  session_title TEXT NOT NULL,
  date_text TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_attendance_student ON attendance_records (student_id);
CREATE INDEX IF NOT EXISTS idx_attendance_date ON attendance_records (date_text);

CREATE TABLE IF NOT EXISTS teacher_messages (
  id TEXT PRIMARY KEY,
  grade_id TEXT NOT NULL,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL,
  comments_locked INTEGER DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_teacher_messages_grade ON teacher_messages (grade_id, created_at);

CREATE TABLE IF NOT EXISTS teacher_message_reactions (
  id TEXT PRIMARY KEY,
  message_id TEXT NOT NULL,
  student_id TEXT NOT NULL,
  emoji TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_message_reaction ON teacher_message_reactions (message_id, student_id, emoji);

CREATE TABLE IF NOT EXISTS teacher_message_comments (
  id TEXT PRIMARY KEY,
  message_id TEXT NOT NULL,
  parent_comment_id TEXT,
  student_id TEXT NOT NULL,
  author_name TEXT NOT NULL,
  is_anonymous INTEGER DEFAULT 0,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_message_comments_message ON teacher_message_comments (message_id, created_at);

CREATE TABLE IF NOT EXISTS forum_posts (
  id TEXT PRIMARY KEY,
  grade_id TEXT NOT NULL,
  visibility_scope TEXT NOT NULL,
  author_gender TEXT NOT NULL,
  author_name TEXT NOT NULL,
  author_role TEXT NOT NULL,
  is_anonymous INTEGER DEFAULT 0,
  branch TEXT NOT NULL,
  title TEXT,
  content TEXT NOT NULL,
  attachment_json TEXT,
  created_at TEXT NOT NULL,
  likes_count INTEGER DEFAULT 0,
  is_pinned INTEGER DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_forum_posts_grade_scope ON forum_posts (grade_id, visibility_scope, created_at);

CREATE TABLE IF NOT EXISTS forum_comments (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL,
  parent_comment_id TEXT,
  author_name TEXT NOT NULL,
  author_role TEXT NOT NULL,
  is_anonymous INTEGER DEFAULT 0,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_forum_comments_post ON forum_comments (post_id, created_at);

CREATE TABLE IF NOT EXISTS teacher_account (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ai_conversations (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL,
  title TEXT NOT NULL,
  is_archived INTEGER DEFAULT 0,
  messages_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ai_conversations_student ON ai_conversations (student_id, updated_at);

CREATE TABLE IF NOT EXISTS payment_requests (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL,
  student_name TEXT NOT NULL,
  student_phone TEXT NOT NULL,
  stage_id TEXT,
  grade_id TEXT,
  amount INTEGER NOT NULL,
  payment_method TEXT NOT NULL,
  sender_number TEXT NOT NULL,
  proof_image_url TEXT NOT NULL,
  proof_image_meta TEXT,
  status TEXT NOT NULL DEFAULT 'pending_review',
  rejection_reason TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_payment_requests_status ON payment_requests (status, created_at);
CREATE INDEX IF NOT EXISTS idx_payment_requests_student ON payment_requests (student_id);

CREATE TABLE IF NOT EXISTS platform_admins (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  job_title TEXT NOT NULL,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  is_super_admin INTEGER DEFAULT 0,
  permissions_json TEXT NOT NULL,
  permission_grants_json TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT
);

CREATE TABLE IF NOT EXISTS class_groups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  stage_id TEXT NOT NULL,
  grade_id TEXT NOT NULL,
  primary_location TEXT NOT NULL,
  sessions_per_week INTEGER NOT NULL DEFAULT 1,
  schedules_json TEXT NOT NULL,
  max_capacity INTEGER,
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_class_groups_grade ON class_groups (grade_id);

-- Session revocation lives in KV (key: revoked:<jti>), so logout works without
-- a KV write per request. Only real logouts write there.
