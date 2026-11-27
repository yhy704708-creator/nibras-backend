-- The teacher's existing sign-in details, carried over from the previous database.
-- INSERT OR IGNORE leaves anything the teacher changes later untouched.
INSERT OR IGNORE INTO platform_admins (id, name, job_title, username, password, is_super_admin, permissions_json, created_at)
VALUES ('admin-root', 'مستر حمادة معتوق', 'المسؤول الأعلى — القيمة المطلقة', 'admin', 'admin', 1, '["*"]', '2026-11-27');

INSERT OR IGNORE INTO teacher_account (id, name, password, updated_at)
VALUES ('teacher-1', 'مستر حمادة معتوق', '112233', '2026-11-27');

INSERT OR IGNORE INTO platform_settings (key, value) VALUES ('teacher_password', '112233');
