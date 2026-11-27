import { SELF } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';

const BASE = 'https://nibras.test';

async function register(phone: string) {
  const res = await SELF.fetch(`${BASE}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fullName: 'طالب',
      gender: 'male',
      phone,
      parentPhone: '01100000555',
      password: 'TestPassword123',
      attendanceType: 'in_person',
      stageId: 'secondary',
      gradeId: 'sec-3',
    }),
  });
  return ((await res.json()) as any).token as string;
}

async function db(token: string, sql: string, args: unknown[] = []) {
  return SELF.fetch(`${BASE}/api/db`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ sql, args }),
  });
}

const INSERT_ADMIN =
  'INSERT OR REPLACE INTO platform_admins (id, name, job_title, username, password, is_super_admin, permissions_json, permission_grants_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)';
const SELECT_ADMINS =
  'SELECT id, name, job_title, username, password, is_super_admin, permissions_json, permission_grants_json, created_at, updated_at FROM platform_admins ORDER BY is_super_admin DESC, created_at ASC';

describe('a student cannot reach staff data', () => {
  it('cannot create an admin account', async () => {
    const token = await register('01000000401');
    const res = await db(token, INSERT_ADMIN, [
      'pwn', 'مخترق', 'x', 'pwned', 'pwned123', 1, '["*"]', null, '2026', '2026',
    ]);
    expect(res.status).toBe(403);
  });

  it('cannot read the admin table', async () => {
    const token = await register('01000000402');
    const res = await db(token, SELECT_ADMINS);
    expect(res.status).toBe(403);
  });

  it('cannot change the teacher password setting', async () => {
    const token = await register('01000000403');
    const res = await db(token, 'INSERT OR REPLACE INTO platform_settings (key, value) VALUES (?, ?)', [
      'teacher_password',
      'hacked',
    ]);
    expect(res.status).toBe(403);
  });

  it('cannot write lessons or groups', async () => {
    const token = await register('01000000404');
    const res = await db(token, 'DELETE FROM sessions WHERE id = ?', ['x']);
    expect(res.status).toBe(403);
  });

  it('still reads its own material', async () => {
    const token = await register('01000000405');
    const res = await db(token, 'SELECT * FROM class_groups WHERE grade_id = ? ORDER BY rowid ASC', ['sec-3']);
    expect(res.status).toBe(200);
  });

  it('still lets the admin manage admins', async () => {
    const login = await SELF.fetch(`${BASE}/api/auth/admin-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'admin' }),
    });
    const token = ((await login.json()) as any).token as string;
    const res = await db(token, SELECT_ADMINS);
    expect(res.status).toBe(200);
  });
});
