import type { AuthedUser, Env, Role } from '../types';
import { HttpError, json, readJson } from '../lib/http';
import { verifyJwt } from '../lib/jwt';
import { readToken } from '../lib/token';
import { ALLOWED_STATEMENTS } from '../data/statements';

/**
 * The single data endpoint for the frontend.
 *
 * The browser still sends the statement it wants, but it can only pick from
 * ALLOWED_STATEMENTS — the exact list of statements the app already uses. That
 * removes the old hole where any visitor could run arbitrary SQL, while keeping
 * the frontend's data layer unchanged.
 */

const SENSITIVE_SETTING_KEYS = new Set(['teacher_password', 'gate_security_code']);
const STUDENT_ID_PATTERN = /^stu_[0-9a-f]{32}$/;

function normalize(sql: string): string {
  return sql.replace(/\s+/g, ' ').trim();
}

/** Statements a visitor may run before signing in. */
function isPublic(statement: string): boolean {
  return statement.startsWith('SELECT') && /\bFROM platform_settings\b/.test(statement);
}

async function optionalUser(request: Request, env: Env): Promise<AuthedUser | null> {
  const credentials = readToken(request);
  if (!credentials || !env.JWT_SECRET) return null;
  try {
    const claims = await verifyJwt(credentials.token, env.JWT_SECRET);
    if (await env.KV.get(`revoked:${claims.jti}`)) return null;
    return { id: claims.sub, role: claims.role as Role, jti: claims.jti };
  } catch {
    return null;
  }
}

type DbRole = 'student' | 'teacher' | 'admin';
const STAFF: DbRole[] = ['teacher', 'admin'];

/**
 * Who may read or write each privileged table. Without this a signed-in student
 * could add themselves to platform_admins and log into the admin dashboard.
 */
const TABLE_RULES: Record<string, { read?: DbRole[]; write?: DbRole[] }> = {
  platform_admins: { read: ['admin'], write: ['admin'] },
  teacher_account: { read: STAFF, write: STAFF },
  platform_settings: { write: STAFF },
  class_groups: { write: STAFF },
  sessions: { write: STAFF },
  assignments: { write: STAFF },
  exams: { write: STAFF },
  trainings: { write: STAFF },
  session_slots: { write: STAFF },
  teacher_messages: { write: STAFF },
};

/** Tables where a student may only ever see their own rows. */
const SELF_SCOPED_TABLES = new Set([
  'students',
  'student_session_progress',
  'student_assignments',
  'student_training_progress',
  'exam_results',
  'attendance_records',
  'ai_conversations',
  'payment_requests',
]);

function targetTable(statement: string): { table: string; write: boolean } | null {
  const patterns: Array<[RegExp, boolean]> = [
    [/^\s*INSERT\s+(?:OR\s+\w+\s+)?INTO\s+([a-z_]+)/i, true],
    [/^\s*UPDATE\s+([a-z_]+)/i, true],
    [/^\s*DELETE\s+FROM\s+([a-z_]+)/i, true],
    [/\bFROM\s+([a-z_]+)/i, false],
  ];
  for (const [pattern, write] of patterns) {
    const match = statement.match(pattern);
    if (match) return { table: match[1].toLowerCase(), write };
  }
  return null;
}

function assertTableAllowed(statement: string, role: DbRole | null): void {
  const target = targetTable(statement);
  if (!target) return;
  const rule = TABLE_RULES[target.table];
  if (!rule) return;
  const allowed = target.write ? rule.write : rule.read;
  if (!allowed) return;
  if (!role || !allowed.includes(role)) {
    throw new HttpError(403, 'forbidden', 'You do not have access to this data');
  }
}

/** The allowlist is not an authorization policy: students may update safe profile
 * fields, but cannot approve their account, grant themselves paid access, or
 * decide a payment request. */
function assertStudentWriteAllowed(statement: string, role: DbRole | null): void {
  if (role !== 'student') return;

  const normalized = normalize(statement);
  const studentUpdate = normalized.match(/^UPDATE students SET (.+?) WHERE /i);
  if (studentUpdate) {
    const assignments = studentUpdate[1];
    if (/\b(account_status|role|password_hash)\s*=/i.test(assignments)) {
      throw new HttpError(403, 'forbidden', 'Students cannot change account access or credentials');
    }
    const paidAssignment = assignments.match(/\bsubscription_paid\s*=\s*([^,]+)/i);
    if (paidAssignment && paidAssignment[1].trim() !== '0') {
      throw new HttpError(403, 'forbidden', 'Students cannot grant or alter paid access');
    }
  }

  if (/^UPDATE payment_requests SET status\s*=/i.test(normalized) ||
      /^DELETE FROM payment_requests\b/i.test(normalized)) {
    throw new HttpError(403, 'forbidden', 'Students cannot review or delete payment requests');
  }
}

export async function handleDb(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'POST') throw new HttpError(405, 'method_not_allowed', 'Use POST');

  const body = await readJson<{ sql?: unknown; args?: unknown }>(request);
  if (typeof body.sql !== 'string') throw new HttpError(422, 'validation_error', 'sql must be a string');

  const statement = normalize(body.sql);
  if (!ALLOWED_STATEMENTS.has(statement)) {
    throw new HttpError(400, 'statement_not_allowed', 'This statement is not part of the application');
  }

  const rawArgs = Array.isArray(body.args) ? body.args : [];
  if (rawArgs.length > 40) throw new HttpError(422, 'validation_error', 'Too many parameters');

  const args = rawArgs.map((value) => {
    if (value === null || value === undefined) return null;
    if (typeof value === 'number' || typeof value === 'boolean') return Number(value);
    if (typeof value === 'string') {
      if (value.length > 200_000) throw new HttpError(422, 'validation_error', 'Parameter too large');
      return value;
    }
    throw new HttpError(422, 'validation_error', 'Parameters must be strings, numbers or null');
  });

  const user = await optionalUser(request, env);
  if (!user && !isPublic(statement)) {
    throw new HttpError(401, 'unauthenticated', 'Sign in to read this data');
  }

  assertTableAllowed(statement, (user?.role as DbRole) ?? null);
  assertStudentWriteAllowed(statement, (user?.role as DbRole) ?? null);

  // A student may only reference their own record, never another student's id.
  if (user?.role === 'student') {
    for (const value of args) {
      if (typeof value === 'string' && STUDENT_ID_PATTERN.test(value) && value !== user.id) {
        throw new HttpError(403, 'forbidden', 'Students cannot act on another student');
      }
    }
  }

  const prepared = env.DB.prepare(statement);
  const bound = args.length ? prepared.bind(...args) : prepared;
  const result = await bound.all<Record<string, unknown>>();
  let rows = result.results ?? [];

  // Listing a table without a parameter would otherwise hand a student every
  // other student's phone number, payments and attendance.
  if (user?.role === 'student') {
    const target = targetTable(statement);
    if (target && SELF_SCOPED_TABLES.has(target.table)) {
      rows = rows.filter((row) => {
        const value = (row as any)?.student_id ?? (target.table === 'students' ? (row as any)?.id : undefined);
        return value === undefined || value === null || String(value) === user.id;
      });
    }
  }

  // A student may read their own row, but never the stored password hash.
  rows = rows.map((row) => {
    if (row && typeof row === 'object' && 'password_hash' in (row as any)) {
      const { password_hash, ...rest } = row as Record<string, unknown>;
      return rest;
    }
    return row;
  });

  const maySeeSecrets = user?.role === 'teacher' || user?.role === 'admin';
  if (!maySeeSecrets && /\bplatform_settings\b/.test(statement)) {
    rows = rows.filter((row) => !SENSITIVE_SETTING_KEYS.has(String((row as any).key ?? '')));
  }

  return json({ rows, changes: result.meta?.changes ?? 0 });
}
