import type { Env } from '../types';
import { SCHEMA_STATEMENTS } from './schema';

/**
 * Creates the tables if they are missing.
 *
 * The normal path is `wrangler d1 migrations apply`, but that needs a CLI or a
 * build step with D1 permissions. This makes a fresh deployment self-healing:
 * the first request that needs data creates the schema, and every later request
 * in the same isolate skips the check. Set AUTO_MIGRATE="false" to turn it off
 * once migrations run reliably in the deploy pipeline.
 */
let ready: Promise<void> | null = null;

export function ensureSchema(env: Env): Promise<void> {
  if (env.AUTO_MIGRATE === 'false') return Promise.resolve();
  if (!ready) {
    ready = apply(env).catch((error) => {
      ready = null;
      throw error;
    });
  }
  return ready;
}

async function apply(env: Env): Promise<void> {
  const row = await env.DB.prepare(
    "SELECT COUNT(*) AS found FROM sqlite_master WHERE type = 'table' AND name = 'students'",
  ).first<{ found: number }>();

  if (!row || Number(row.found) === 0) {
    for (const statement of SCHEMA_STATEMENTS) {
      await env.DB.prepare(statement).run();
    }
    console.log('Schema created', { statements: SCHEMA_STATEMENTS.length });
  }

  await addMissingColumns(env);
  await repairStaffTables(env);
  await seedStaffDefaults(env);
}

/**
 * The teacher's existing sign-in details, carried over from the previous database:
 * the admin account is admin/admin and the teacher password is 112233.
 * INSERT OR IGNORE leaves anything the teacher changes later untouched.
 */
const STAFF_SEED_STATEMENTS = [
  `INSERT OR IGNORE INTO platform_admins (id, name, job_title, username, password, is_super_admin, permissions_json, created_at) VALUES ('admin-root', 'مستر حمادة معتوق', 'المسؤول الأعلى — القيمة المطلقة', 'admin', 'admin', 1, '["*"]', '2026-11-27')`,
  `INSERT OR IGNORE INTO teacher_account (id, name, password, updated_at) VALUES ('teacher-1', 'مستر حمادة معتوق', '112233', '2026-11-27')`,
  `INSERT OR IGNORE INTO platform_settings (key, value) VALUES ('teacher_password', '112233')`,
];

async function seedStaffDefaults(env: Env): Promise<void> {
  for (const statement of STAFF_SEED_STATEMENTS) {
    await env.DB.prepare(statement).run();
  }
}

/**
 * The staff tables were first created with password_hash, but the teacher app
 * reads and writes a plain staff password. They hold no student data, so they
 * are recreated when the old shape is found.
 */
async function repairStaffTables(env: Env): Promise<void> {
  const info = await env.DB.prepare('PRAGMA table_info(platform_admins)').all<{ name: string }>();
  const columns = new Set((info.results ?? []).map((column) => String(column.name)));
  if (columns.size === 0 || columns.has('password')) return;

  const statements = [
    'DROP TABLE IF EXISTS platform_admins',
    `CREATE TABLE platform_admins (id TEXT PRIMARY KEY, name TEXT NOT NULL, job_title TEXT NOT NULL, username TEXT UNIQUE NOT NULL, password TEXT NOT NULL, is_super_admin INTEGER DEFAULT 0, permissions_json TEXT NOT NULL, permission_grants_json TEXT, created_at TEXT NOT NULL, updated_at TEXT)`,
    'DROP TABLE IF EXISTS teacher_account',
    `CREATE TABLE teacher_account (id TEXT PRIMARY KEY, name TEXT NOT NULL, password TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  ];
  for (const statement of statements) await env.DB.prepare(statement).run();
  console.log('Recreated the staff tables with the password column');
}

/** Columns added after the first release; safe to run on every cold start. */
const STUDENT_COLUMNS_ADDED_LATER: Array<[string, string]> = [['group_id', 'TEXT']];

async function addMissingColumns(env: Env): Promise<void> {
  const info = await env.DB.prepare('PRAGMA table_info(students)').all<{ name: string }>();
  const existing = new Set((info.results ?? []).map((column) => String(column.name)));

  for (const [name, definition] of STUDENT_COLUMNS_ADDED_LATER) {
    if (existing.has(name)) continue;
    await env.DB.prepare(`ALTER TABLE students ADD COLUMN ${name} ${definition}`).run();
    console.log('Added column', { table: 'students', name });
  }
}
