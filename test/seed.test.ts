import { SELF } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';

const BASE = 'https://nibras.test';

async function post(path: string, body: unknown) {
  return SELF.fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('defaults carried over from the old database', () => {
  it('accepts the admin account admin/admin', async () => {
    const res = await post('/api/auth/admin-login', { username: 'admin', password: 'admin' });
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.admin.username).toBe('admin');
    expect(body.admin.isSuperAdmin).toBe(true);
  });

  it('accepts the teacher password 112233', async () => {
    const res = await post('/api/auth/staff-login', { password: '112233' });
    expect(res.status).toBe(200);
  });

  it('allows login but keeps new students pending access review by default', async () => {
    const created = await post('/api/auth/register', {
      fullName: 'طالب جديد',
      gender: 'female',
      phone: '01000000311',
      parentPhone: '01100000311',
      password: 'TestPassword123',
      attendanceType: 'online_only',
      stageId: 'secondary',
      gradeId: 'sec-3',
    });
    expect(created.status).toBe(201);

    const login = await post('/api/auth/login', { phone: '01000000311', password: 'TestPassword123' });
    expect(login.status).toBe(200);
    const body = (await login.json()) as any;
    expect(body.student.accountStatus).toBe('pending_approval');
  });

  it('refuses an upload without a signed-in user', async () => {
    const res = await SELF.fetch(`${BASE}/api/upload`, { method: 'POST', body: new FormData() });
    expect(res.status).toBe(401);
  });
});
