-- The teacher's own app writes and reads a plain staff password in
-- platform_admins.password and teacher_account.password, so the staff tables
-- keep that column. These two tables hold no student data and are recreated
-- empty; students keep the hashed password_hash path.
DROP TABLE IF EXISTS platform_admins;
CREATE TABLE platform_admins (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  job_title TEXT NOT NULL,
  username TEXT UNIQUE NOT NULL,
  password TEXT NOT NULL,
  is_super_admin INTEGER DEFAULT 0,
  permissions_json TEXT NOT NULL,
  permission_grants_json TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT
);

DROP TABLE IF EXISTS teacher_account;
CREATE TABLE teacher_account (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  password TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
