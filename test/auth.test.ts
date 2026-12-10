import { SELF, env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';

const BASE = 'https://example.com';

let phoneCounter = 0;
function uniquePhone(): string {
  phoneCounter += 1;
  return `010${String(10000000 + phoneCounter).padStart(8, '0')}`;
}

function validBody(overrides: Record<string, unknown> = {}) {
  return {
    fullName: 'أحمد محمود',
    gender: 'male',
    phone: uniquePhone(),
    parentPhone: '01111111111',
    password: 'correct-horse-battery',
    attendanceType: 'online_only',
    stageId: 'secondary',
    gradeId: 'sec-3',
    ...overrides,
  };
}

async function post(path: string, body: unknown, headers: Record<string, string> = {}) {
  return SELF.fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

function cookieFrom(response: Response): string {
  const setCookie = response.headers.get('Set-Cookie') || '';
  return setCookie.split(';')[0];
}

describe('health and config', () => {
  it('reports both bindings as reachable', async () => {
    const res = await SELF.fetch(`${BASE}/api/health`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.ok).toBe(true);
    expect(body.bindings).toEqual({ DB: 'ok', KV: 'ok' });
  });

  it('exposes the AI fallback from the Worker, not the bundle', async () => {
    const res = await SELF.fetch(`${BASE}/api/config`);
    const body = (await res.json()) as any;
    expect(body.aiFallback.url).toBe('https://fallback.example.workers.dev');
  });

  it('returns a structured 404 for unknown routes', async () => {
    const res = await SELF.fetch(`${BASE}/api/nope`);
    expect(res.status).toBe(404);
    const body = (await res.json()) as any;
    expect(body.error.code).toBe('not_found');
  });
});

describe('registration', () => {
  it('creates a student, starts a session and never stores the password', async () => {
    const payload = validBody();
    const res = await post('/api/auth/register', payload);
    expect(res.status).toBe(201);

    const body = (await res.json()) as any;
    expect(body.student.phone).toBe(payload.phone);
    expect(body.student.accountStatus).toBe('pending_approval');
    expect(body.student.studentPlan).toMatchObject({ weeklySessionsCount: 1 });

    const setCookie = res.headers.get('Set-Cookie') || '';
    expect(setCookie).toContain('__Host-nibras_session=');
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('Secure');
    expect(setCookie).not.toContain('Domain=');

    const row = await env.DB.prepare('SELECT password_hash FROM students WHERE phone = ?')
      .bind(payload.phone)
      .first<{ password_hash: string }>();
    expect(row?.password_hash).toMatch(/^pbkdf2-sha256\$/);
    expect(row?.password_hash).not.toContain(payload.password);
  });

  it('requires and validates an in-person group before creating the account', async () => {
    const missing = await post('/api/auth/register', validBody({ attendanceType: 'in_person' }));
    expect(missing.status).toBe(422);
    expect(((await missing.json()) as any).error.code).toBe('group_required');

    const unavailable = await post('/api/auth/register', validBody({ attendanceType: 'in_person', groupId: 'no-such-group' }));
    expect(unavailable.status).toBe(422);
    expect(((await unavailable.json()) as any).error.code).toBe('group_unavailable');

    await env.DB.prepare(`INSERT INTO class_groups (id, name, stage_id, grade_id, primary_location, sessions_per_week, schedules_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind('test-group-sec3', 'مجموعة اختبار', 'secondary', 'sec-3', 'قاعة الاختبار', 1, '[]', new Date().toISOString())
      .run();
    const valid = await post('/api/auth/register', validBody({ attendanceType: 'in_person', groupId: 'test-group-sec3' }));
    expect(valid.status).toBe(201);
    expect(((await valid.json()) as any).student.accountStatus).toBe('pending_approval');
  });

  it('rejects a duplicate phone number', async () => {
    const payload = validBody();
    expect((await post('/api/auth/register', payload)).status).toBe(201);
    const second = await post('/api/auth/register', { ...payload, phone: payload.phone });
    expect(second.status).toBe(409);
  });

  it('rejects a short password and a bad gender', async () => {
    expect((await post('/api/auth/register', validBody({ password: 'short' }))).status).toBe(422);
    expect((await post('/api/auth/register', validBody({ gender: 'other' }))).status).toBe(422);
  });

  it('requires a JSON content type', async () => {
    const res = await SELF.fetch(`${BASE}/api/auth/register`, { method: 'POST', body: 'nope' });
    expect(res.status).toBe(415);
  });
});

describe('login, session and logout', () => {
  it('logs in with the right password only', async () => {
    const payload = validBody();
    await post('/api/auth/register', payload);

    const good = await post('/api/auth/login', { phone: payload.phone, password: payload.password });
    expect(good.status).toBe(200);

    const bad = await post('/api/auth/login', { phone: payload.phone, password: 'wrong-password' });
    expect(bad.status).toBe(401);
    expect(((await bad.json()) as any).error.code).toBe('invalid_credentials');
  });

  it('reads the session back from the cookie and revokes it on logout', async () => {
    const payload = validBody();
    await post('/api/auth/register', payload);
    const login = await post('/api/auth/login', { phone: payload.phone, password: payload.password });
    const cookie = cookieFrom(login);

    const me = await SELF.fetch(`${BASE}/api/auth/me`, { headers: { Cookie: cookie } });
    expect(me.status).toBe(200);
    expect(((await me.json()) as any).student.phone).toBe(payload.phone);

    const logout = await SELF.fetch(`${BASE}/api/auth/logout`, { method: 'POST', headers: { Cookie: cookie } });
    expect(logout.status).toBe(200);
    expect(logout.headers.get('Set-Cookie')).toContain('Max-Age=0');

    const afterLogout = await SELF.fetch(`${BASE}/api/auth/me`, { headers: { Cookie: cookie } });
    expect(afterLogout.status).toBe(401);
  });

  it('rejects a tampered cookie', async () => {
    const payload = validBody();
    await post('/api/auth/register', payload);
    const login = await post('/api/auth/login', { phone: payload.phone, password: payload.password });
    const cookie = cookieFrom(login);
    const tampered = `${cookie.slice(0, -3)}abc`;

    const res = await SELF.fetch(`${BASE}/api/auth/me`, { headers: { Cookie: tampered } });
    expect(res.status).toBe(401);
  });

  it('has no session without a cookie', async () => {
    const res = await SELF.fetch(`${BASE}/api/auth/me`);
    expect(res.status).toBe(401);
  });

  it('locks out after repeated failed attempts', async () => {
    const payload = validBody();
    await post('/api/auth/register', payload);
    let lastStatus = 0;
    for (let i = 0; i < 12; i += 1) {
      const res = await post('/api/auth/login', { phone: payload.phone, password: 'nope-nope-nope' });
      lastStatus = res.status;
    }
    expect(lastStatus).toBe(429);
  });
});

describe('CORS', () => {
  it('answers preflight for an allowed origin', async () => {
    const res = await SELF.fetch(`${BASE}/api/auth/login`, {
      method: 'OPTIONS',
      headers: { Origin: 'http://localhost:5173', 'Access-Control-Request-Method': 'POST' },
    });
    expect(res.status).toBe(204);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('http://localhost:5173');
    expect(res.headers.get('Access-Control-Allow-Credentials')).toBe('true');
  });

  it('does not reflect an unknown origin', async () => {
    const res = await SELF.fetch(`${BASE}/api/health`, { headers: { Origin: 'https://evil.example' } });
    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });
});

describe('bearer tokens (for an API on a different site)', () => {
  it('returns a token on login and accepts it without a cookie', async () => {
    const payload = validBody();
    await post('/api/auth/register', payload);
    const login = await post('/api/auth/login', { phone: payload.phone, password: payload.password });
    const body = (await login.json()) as any;

    expect(typeof body.token).toBe('string');
    expect(body.token.split('.')).toHaveLength(3);
    expect(body.expiresIn).toBeGreaterThan(0);

    const me = await SELF.fetch(`${BASE}/api/auth/me`, {
      headers: { Authorization: `Bearer ${body.token}` },
    });
    expect(me.status).toBe(200);
    expect(((await me.json()) as any).student.phone).toBe(payload.phone);
  });

  it('rejects a forged bearer token', async () => {
    const res = await SELF.fetch(`${BASE}/api/auth/me`, {
      headers: { Authorization: 'Bearer not.a.real-token' },
    });
    expect(res.status).toBe(401);
  });

  it('revokes a bearer token on logout', async () => {
    const payload = validBody();
    await post('/api/auth/register', payload);
    const login = await post('/api/auth/login', { phone: payload.phone, password: payload.password });
    const { token } = (await login.json()) as any;

    const logout = await SELF.fetch(`${BASE}/api/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(logout.status).toBe(200);

    const after = await SELF.fetch(`${BASE}/api/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(after.status).toBe(401);
  });
});
