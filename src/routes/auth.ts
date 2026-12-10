import type { Env } from '../types';
import {
  HttpError,
  json,
  newId,
  nowIso,
  optionalString,
  readJson,
  requireOneOf,
  requirePhone,
  requireString,
} from '../lib/http';
import { hashPassword, iterationsFromEnv, verifyPassword as verifyPasswordHash } from '../lib/password';
import { signJwt } from '../lib/jwt';

function parseJsonArray(value: unknown): unknown[] {
  if (typeof value !== 'string' || !value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
import { SESSION_COOKIE, clearedSessionCookie, sessionCookie } from '../lib/cookie';
import { requireAuth } from '../middleware/auth';

const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30;
const LOGIN_ATTEMPT_LIMIT = 10;
const LOGIN_ATTEMPT_WINDOW_SECONDS = 60 * 15;

const DEFAULT_STUDENT_PLAN = JSON.stringify({
  isCompleted: false,
  weeklySessionsCount: 1,
  selectedSlotIds: [],
  weeklySchedule: [],
});

const STUDENT_COLUMNS = `id, full_name, gender, phone, parent_phone, attendance_type,
  stage_id, grade_id, avatar_url, avatar_meta, bio, account_status, subscription_paid,
  payment_method, payment_reference, privacy_settings, student_plan, joined_at, last_active_at,
  group_id, rejection_reason, subscription_starts_at, subscription_expires_at, is_device_banned`;

export interface StudentDto {
  id: string;
  fullName: string;
  gender: string;
  phone: string;
  parentPhone: string;
  attendanceType: string;
  stageId: string;
  gradeId: string;
  avatarUrl: string | null;
  avatarMeta: string | null;
  bio: string | null;
  accountStatus: string;
  subscriptionPaid: boolean;
  subscriptionStartsAt: string | null;
  subscriptionExpiresAt: string | null;
  groupId: string | null;
  rejectionReason: string | null;
  isDeviceBanned: boolean;
  paymentMethod: string | null;
  paymentReference: string | null;
  privacySettings: unknown;
  studentPlan: unknown;
  joinedAt: string;
  lastActiveAt: string;
}

function parseJsonColumn(value: unknown): unknown {
  if (typeof value !== 'string' || !value) return null;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

export function toStudentDto(row: Record<string, any>): StudentDto {
  return {
    id: String(row.id),
    fullName: String(row.full_name),
    gender: String(row.gender),
    phone: String(row.phone),
    parentPhone: String(row.parent_phone),
    attendanceType: String(row.attendance_type),
    stageId: String(row.stage_id),
    gradeId: String(row.grade_id),
    avatarUrl: row.avatar_url ?? null,
    avatarMeta: row.avatar_meta ?? null,
    bio: row.bio ?? null,
    accountStatus: String(row.account_status),
    subscriptionPaid: Number(row.subscription_paid) === 1,
    subscriptionStartsAt: row.subscription_starts_at ? String(row.subscription_starts_at) : null,
    subscriptionExpiresAt: row.subscription_expires_at ? String(row.subscription_expires_at) : null,
    groupId: row.group_id ? String(row.group_id) : null,
    rejectionReason: row.rejection_reason ? String(row.rejection_reason) : null,
    isDeviceBanned: Number(row.is_device_banned) === 1,
    paymentMethod: row.payment_method ?? null,
    paymentReference: row.payment_reference ?? null,
    privacySettings: parseJsonColumn(row.privacy_settings),
    studentPlan: parseJsonColumn(row.student_plan),
    joinedAt: String(row.joined_at),
    lastActiveAt: String(row.last_active_at),
  };
}

function secretFor(env: Env): string {
  if (!env.JWT_SECRET) throw new HttpError(500, 'server_misconfigured', 'JWT_SECRET is not set');
  return env.JWT_SECRET;
}

async function issueSession(
  env: Env,
  studentId: string,
  role: 'student' | 'teacher' | 'admin' = 'student',
): Promise<{ token: string; setCookie: string; maxAge: number }> {
  const { token } = await signJwt({ sub: studentId, role }, secretFor(env), SESSION_TTL_SECONDS);
  return {
    token,
    setCookie: sessionCookie(token, SESSION_TTL_SECONDS, true),
    maxAge: SESSION_TTL_SECONDS,
  };
}

async function checkLoginRateLimit(env: Env, phone: string): Promise<void> {
  const attempts = Number((await env.KV.get(`rl:login:${phone}`)) || 0);
  if (attempts >= LOGIN_ATTEMPT_LIMIT) {
    throw new HttpError(429, 'too_many_attempts', 'Too many failed attempts. Try again later.');
  }
}

async function recordLoginFailure(env: Env, phone: string): Promise<void> {
  const key = `rl:login:${phone}`;
  const attempts = Number((await env.KV.get(key)) || 0) + 1;
  await env.KV.put(key, String(attempts), { expirationTtl: LOGIN_ATTEMPT_WINDOW_SECONDS });
}

async function clearLoginFailures(env: Env, phone: string): Promise<void> {
  await env.KV.delete(`rl:login:${phone}`);
}

async function register(request: Request, env: Env): Promise<Response> {
  const body = await readJson(request);

  const fullName = requireString(body.fullName, 'fullName', { min: 3, max: 120 });
  const gender = requireOneOf(body.gender, 'gender', ['male', 'female'] as const);
  const phone = requirePhone(body.phone, 'phone');
  const parentPhone = requirePhone(body.parentPhone, 'parentPhone');
  const password = requireString(body.password, 'password', { min: 8, max: 200 });
  const attendanceType = requireOneOf(body.attendanceType, 'attendanceType', ['in_person', 'online_only'] as const);
  const stageId = requireString(body.stageId, 'stageId', { min: 1, max: 60 });
  const gradeId = requireString(body.gradeId, 'gradeId', { min: 1, max: 60 });
  const bio = optionalString(body.bio, 'bio', 1000);
  const avatarUrl = optionalString(body.avatarUrl, 'avatarUrl', 4000);
  const avatarMeta = optionalString(body.avatarMeta, 'avatarMeta', 4000);
  const paymentMethod = optionalString(body.paymentMethod, 'paymentMethod', 60);
  const paymentReference = optionalString(body.paymentReference, 'paymentReference', 200);
  const groupId = optionalString(body.groupId, 'groupId', 120);

  if (attendanceType === 'in_person') {
    if (!groupId) {
      throw new HttpError(422, 'group_required', 'Choose an in-person class group');
    }
    const group = await env.DB.prepare('SELECT id FROM class_groups WHERE id = ? AND grade_id = ?')
      .bind(groupId, gradeId).first();
    if (!group) {
      throw new HttpError(422, 'group_unavailable', 'The selected group is unavailable for this grade');
    }
  }

  const existing = await env.DB.prepare('SELECT id FROM students WHERE phone = ?').bind(phone).first();
  if (existing) {
    throw new HttpError(409, 'phone_taken', 'This phone number is already registered');
  }

  // Check if device fingerprint is banned
  const deviceFingerprint = typeof body.deviceFingerprint === 'string' ? body.deviceFingerprint.trim() : null;
  if (deviceFingerprint) {
    const bannedDevice = await env.DB.prepare('SELECT id FROM students WHERE device_fingerprint = ? AND is_device_banned = 1').bind(deviceFingerprint).first();
    if (bannedDevice) {
      throw new HttpError(403, 'device_banned', 'This device is banned from creating new accounts. Please contact support.');
    }
  }

  const iterations = iterationsFromEnv(env.PBKDF2_ITERATIONS);
  const passwordHash = await hashPassword(password, iterations);
  const id = newId('stu');
  const timestamp = nowIso();

  await env.DB.prepare(
    `INSERT INTO students (id, full_name, gender, phone, parent_phone, password_hash,
      attendance_type, stage_id, grade_id, bio, avatar_url, avatar_meta, payment_method,
      payment_reference, group_id, account_status, subscription_paid,
      student_plan, device_fingerprint, joined_at, last_active_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`,
  )
    .bind(
      id, fullName, gender, phone, parentPhone, passwordHash, attendanceType, stageId, gradeId,
      bio, avatarUrl, avatarMeta, paymentMethod, paymentReference, groupId,
      autoApprovesStudents(env) ? 'approved' : 'pending_approval',
      groupId ? JSON.stringify({ ...JSON.parse(DEFAULT_STUDENT_PLAN), selectedSlotIds: [groupId] }) : DEFAULT_STUDENT_PLAN,
      deviceFingerprint,
      timestamp, timestamp,
    )
    .run();

  const row = await env.DB.prepare(`SELECT ${STUDENT_COLUMNS} FROM students WHERE id = ?`).bind(id).first();
  const session = await issueSession(env, id);

  // The token is returned in the body as well as the cookie so the frontend can
  // use `Authorization: Bearer` when the API is on a different site.
  return json(
    { student: toStudentDto(row as Record<string, any>), token: session.token, expiresIn: session.maxAge },
    201,
    { 'Set-Cookie': session.setCookie },
  );
}

/** Access review is on by default; opt-in auto-approval is an explicit deployment choice. */
function autoApprovesStudents(env: Env): boolean {
  return String(env.AUTO_APPROVE_STUDENTS ?? 'false').toLowerCase() === 'true';
}

async function login(request: Request, env: Env): Promise<Response> {
  const body = await readJson(request);
  const phone = requirePhone(body.phone, 'phone');
  const password = requireString(body.password, 'password', { min: 1, max: 200 });

  await checkLoginRateLimit(env, phone);

  const row = await env.DB.prepare(
    `SELECT ${STUDENT_COLUMNS}, password_hash FROM students WHERE phone = ?`,
  )
    .bind(phone)
    .first<Record<string, any>>();

  // Hash anyway when the account is missing so response timing does not reveal
  // whether a phone number is registered.
  const storedHash = row?.password_hash ?? `pbkdf2-sha256$25000$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA`;
  const passwordMatches = await verifyPasswordHash(password, String(storedHash));

  if (!row || !passwordMatches) {
    await recordLoginFailure(env, phone);
    throw new HttpError(401, 'invalid_credentials', 'Phone number or password is incorrect');
  }

  if (row.account_status === 'rejected') {
    throw new HttpError(403, 'account_blocked', 'This account has been blocked by the platform');
  }

  // Check device ban
  if (row.is_device_banned) {
    throw new HttpError(403, 'device_banned', 'This device has been banned from the platform. Please contact support.');
  }

  // Record device fingerprint if provided
  const deviceFingerprint = typeof body.deviceFingerprint === 'string' ? body.deviceFingerprint.trim() : null;
  if (deviceFingerprint) {
    await env.DB.prepare('UPDATE students SET device_fingerprint = ? WHERE id = ?').bind(deviceFingerprint, row.id).run();
  }

  await clearLoginFailures(env, phone);

  if (row.account_status === 'pending_approval' && autoApprovesStudents(env)) {
    await env.DB.prepare("UPDATE students SET account_status = 'active' WHERE id = ?").bind(row.id).run();
    row.account_status = 'active';
  }

  const timestamp = nowIso();
  await env.DB.prepare('UPDATE students SET last_active_at = ? WHERE id = ?').bind(timestamp, row.id).run();
  row.last_active_at = timestamp;

  const session = await issueSession(env, String(row.id));
  return json(
    { student: toStudentDto(row), token: session.token, expiresIn: session.maxAge },
    200,
    { 'Set-Cookie': session.setCookie },
  );
}

async function logout(request: Request, env: Env): Promise<Response> {
  const user = await requireAuth(request, env);
  // Revoke this specific token for the rest of its lifetime.
  await env.KV.put(`revoked:${user.jti}`, '1', { expirationTtl: SESSION_TTL_SECONDS });
  return json({ ok: true }, 200, { 'Set-Cookie': clearedSessionCookie(true) });
}

async function me(request: Request, env: Env): Promise<Response> {
  const user = await requireAuth(request, env, ['student']);
  const row = await env.DB.prepare(`SELECT ${STUDENT_COLUMNS} FROM students WHERE id = ?`)
    .bind(user.id)
    .first();
  if (!row) throw new HttpError(401, 'unauthenticated', 'Account no longer exists');
  return json({ student: toStudentDto(row as Record<string, any>) });
}


/**
 * The teacher, the staff account and the gate code still live as plain values in
 * platform_settings / platform_admins, exactly as the old frontend wrote them.
 * These endpoints check them server side and hand back a signed token, so the
 * browser no longer decides whether a password was correct.
 */
async function staffLogin(request: Request, env: Env): Promise<Response> {
  const body = await readJson<{ password?: unknown }>(request);
  const password = requireString(body.password, 'password', { min: 1, max: 200 }).trim();

  const direct = await env.DB.prepare('SELECT id FROM teacher_account WHERE password = ? LIMIT 1')
    .bind(password)
    .first();
  const viaSetting = await env.DB.prepare(
    'SELECT key FROM platform_settings WHERE key = ? AND value = ? LIMIT 1',
  )
    .bind('teacher_password', password)
    .first();

  if (!direct && !viaSetting) {
    throw new HttpError(401, 'invalid_credentials', 'كلمة المرور غير صحيحة');
  }

  const session = await issueSession(env, 'teacher', 'teacher');
  return json({ token: session.token, expiresIn: session.maxAge }, 200, {
    'Set-Cookie': session.setCookie,
  });
}

async function adminLogin(request: Request, env: Env): Promise<Response> {
  const body = await readJson<{ username?: unknown; password?: unknown }>(request);
  const username = requireString(body.username, 'username', { min: 1, max: 120 }).trim().toLowerCase();
  const password = requireString(body.password, 'password', { min: 1, max: 200 }).trim();

  const row = await env.DB.prepare(
    'SELECT id, name, job_title, username, password, is_super_admin, permissions_json, permission_grants_json, created_at, updated_at FROM platform_admins WHERE LOWER(username) = ? LIMIT 1',
  )
    .bind(username)
    .first<Record<string, any>>();

  if (!row || String(row.password) !== password) {
    throw new HttpError(401, 'invalid_credentials', 'بيانات الدخول غير صحيحة');
  }

  const session = await issueSession(env, String(row.id), 'admin');
  return json(
    {
      token: session.token,
      expiresIn: session.maxAge,
      admin: {
        id: String(row.id),
        name: String(row.name ?? ''),
        jobTitle: String(row.job_title ?? ''),
        username: String(row.username ?? ''),
        isSuperAdmin: Number(row.is_super_admin) === 1,
        permissions: parseJsonArray(row.permissions_json),
        permissionGrants: parseJsonArray(row.permission_grants_json),
        createdAt: String(row.created_at ?? ''),
        updatedAt: row.updated_at ? String(row.updated_at) : undefined,
      },
    },
    200,
    { 'Set-Cookie': session.setCookie },
  );
}

async function verifyGate(request: Request, env: Env): Promise<Response> {
  const body = await readJson<{ code?: unknown }>(request);
  const code = requireString(body.code, 'code', { min: 1, max: 60 }).trim();

  const row = await env.DB.prepare('SELECT value FROM platform_settings WHERE key = ? LIMIT 1')
    .bind('gate_security_code')
    .first<{ value: string }>();

  const expected = row?.value ? String(row.value).trim() : '123456';
  return json({ ok: expected === code });
}

async function changePassword(request: Request, env: Env): Promise<Response> {
  const user = await requireAuth(request, env, ['student', 'teacher', 'admin']);
  const body = await readJson<{ currentPassword?: unknown; newPassword?: unknown; studentId?: unknown }>(request);
  const newPassword = requireString(body.newPassword, 'newPassword', { min: 8, max: 200 });

  const isStaff = user.role === 'teacher' || user.role === 'admin';
  const targetId = isStaff
    ? (optionalString(body.studentId, 'studentId', 120) ?? user.id)
    : user.id;

  if (!isStaff && targetId !== user.id) {
    throw new HttpError(403, 'forbidden', 'Students can only change their own password');
  }

  const row = await env.DB.prepare('SELECT password_hash FROM students WHERE id = ?')
    .bind(targetId)
    .first<{ password_hash: string }>();
  if (!row) throw new HttpError(404, 'not_found', 'Account no longer exists');

  // A student changing their own password through an active session does not
  // have to repeat the old one; staff can reset without knowing it either.
  const currentPassword = optionalString(body.currentPassword, 'currentPassword', 200);
  if (!isStaff && currentPassword && !(await verifyPasswordHash(currentPassword, String(row.password_hash)))) {
    throw new HttpError(401, 'invalid_credentials', 'كلمة المرور الحالية غير صحيحة');
  }

  const iterations = iterationsFromEnv(env.PBKDF2_ITERATIONS);
  const next = await hashPassword(newPassword, iterations);
  await env.DB.prepare('UPDATE students SET password_hash = ? WHERE id = ?')
    .bind(next, targetId)
    .run();

  return json({ ok: true });
}

async function checkStudentPassword(request: Request, env: Env): Promise<Response> {
  const user = await requireAuth(request, env, ['student']);
  const body = await readJson<{ password?: unknown }>(request);
  const password = requireString(body.password, 'password', { min: 1, max: 200 }).trim();

  const row = await env.DB.prepare('SELECT password_hash FROM students WHERE id = ?')
    .bind(user.id)
    .first<{ password_hash: string }>();
  if (!row) throw new HttpError(401, 'unauthenticated', 'Account no longer exists');

  return json({ ok: await verifyPasswordHash(password, String(row.password_hash)) });
}

export async function handleAuth(request: Request, env: Env, path: string): Promise<Response> {
  const method = request.method;
  const route = path.replace(/^\/api\/auth/, '') || '/';

  if (route === '/register' && method === 'POST') return register(request, env);
  if (route === '/login' && method === 'POST') return login(request, env);
  if (route === '/logout' && method === 'POST') return logout(request, env);
  if (route === '/me' && method === 'GET') return me(request, env);
  if (route === '/staff-login' && method === 'POST') return staffLogin(request, env);
  if (route === '/admin-login' && method === 'POST') return adminLogin(request, env);
  if (route === '/gate' && method === 'POST') return verifyGate(request, env);
  if (route === '/verify-password' && method === 'POST') return checkStudentPassword(request, env);
  if (route === '/change-password' && method === 'POST') return changePassword(request, env);

  throw new HttpError(404, 'not_found', `No auth route for ${method} ${path}`);
}

export { SESSION_COOKIE };
