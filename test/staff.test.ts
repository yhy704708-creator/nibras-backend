import { env, SELF } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';

const BASE = 'https://nibras.test';

async function post(path: string, body: unknown, token?: string) {
  return SELF.fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
}

async function student(phone: string, password = 'TestPassword123') {
  const res = await post('/api/auth/register', {
    fullName: 'طالب موظفين',
    gender: 'male',
    phone,
    parentPhone: '01100000077',
    password,
    attendanceType: 'online_only',
    stageId: 'secondary',
    gradeId: 'sec-3',
  });
  return (await res.json()) as any;
}

describe('staff and admin sign-in', () => {
  it('accepts the teacher password stored in settings', async () => {
    await env.DB.prepare('INSERT OR REPLACE INTO platform_settings (key, value) VALUES (?, ?)')
      .bind('teacher_password', 'teacher-pass-123')
      .run();
    const ok = await post('/api/auth/staff-login', { password: 'teacher-pass-123' });
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as any).token).toBeTruthy();

    const bad = await post('/api/auth/staff-login', { password: 'nope' });
    expect(bad.status).toBe(401);
  });

  it('checks the gate code on the server', async () => {
    await env.DB.prepare('INSERT OR REPLACE INTO platform_settings (key, value) VALUES (?, ?)')
      .bind('gate_security_code', '998877')
      .run();
    expect(((await (await post('/api/auth/gate', { code: '998877' })).json()) as any).ok).toBe(true);
    expect(((await (await post('/api/auth/gate', { code: '000000' })).json()) as any).ok).toBe(false);
  });

  it('lets a student change their own password and then sign in with it', async () => {
    const created = await student('01000000201');
    const res = await post('/api/auth/change-password', { newPassword: 'BrandNewPass123' }, created.token);
    expect(res.status).toBe(200);

    const oldLogin = await post('/api/auth/login', { phone: '01000000201', password: 'TestPassword123' });
    expect(oldLogin.status).toBe(401);

    const newLogin = await post('/api/auth/login', { phone: '01000000201', password: 'BrandNewPass123' });
    expect(newLogin.status).toBe(200);
  });

  it('lets an admin sign in and returns the admin record', async () => {
    await env.DB.prepare(
      'INSERT OR REPLACE INTO platform_admins (id, name, job_title, username, password, is_super_admin, permissions_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    )
      .bind('adm_1', 'مدير', 'مدير المنصة', 'admin', 'admin-pass', 1, '[]', '2026-01-01')
      .run();

    const res = await post('/api/auth/admin-login', { username: 'ADMIN', password: 'admin-pass' });
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.token).toBeTruthy();
    expect(body.admin.isSuperAdmin).toBe(true);
    expect(body.admin.password).toBeUndefined();

    const bad = await post('/api/auth/admin-login', { username: 'admin', password: 'wrong' });
    expect(bad.status).toBe(401);
  });
});
