import { env, SELF } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';

const BASE = 'https://nibras.test';

function body(phone = '01000000099') {
  return {
    fullName: 'طالب بيانات',
    gender: 'male',
    phone,
    parentPhone: '01100000099',
    password: 'TestPassword123',
    attendanceType: 'online_only',
    stageId: 'secondary',
    gradeId: 'sec-3',
  };
}

async function signUp(phone = '01000000099') {
  const res = await SELF.fetch(`${BASE}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body(phone)),
  });
  const json = (await res.json()) as any;
  return { token: json.token as string, id: json.student.id as string };
}

async function run(sql: string, args: unknown[] = [], token?: string) {
  return SELF.fetch(`${BASE}/api/db`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ sql, args }),
  });
}

describe('data endpoint', () => {
  it('refuses SQL that is not part of the application', async () => {
    const res = await run('DROP TABLE students');
    expect(res.status).toBe(400);
    expect(((await res.json()) as any).error.code).toBe('statement_not_allowed');
  });

  it('refuses to read a stored student password through the data endpoint', async () => {
    const { token, id } = await signUp('01000000098');
    const res = await run('SELECT password FROM students WHERE id = ? LIMIT 1', [id], token);
    expect(res.status).toBe(400);
  });

  it('refuses arbitrary reads from a stranger', async () => {
    const res = await run('SELECT * FROM ai_conversations WHERE student_id = ? ORDER BY rowid DESC', ['stu_stranger']);
    expect(res.status).toBe(401);
  });

  it('lets a signed-in student read their own row', async () => {
    const { token, id } = await signUp();
    const res = await run('SELECT * FROM student_session_progress WHERE student_id = ?', [id], token);
    expect(res.status).toBe(200);
    const rows = ((await res.json()) as any).rows;
    expect(Array.isArray(rows)).toBe(true);
  });

  it('stops a student from reading another student', async () => {
    const first = await signUp('01000000101');
    const second = await signUp('01000000102');
    const res = await run('SELECT * FROM student_session_progress WHERE student_id = ?', [second.id], first.token);
    expect(res.status).toBe(403);
  });

  it('prevents a student from approving their own account or granting paid access', async () => {
    const { token, id } = await signUp('01000000103');
    const approval = await run('UPDATE students SET account_status = ? WHERE id = ?', ['approved', id], token);
    const paid = await run('UPDATE students SET subscription_paid = ? WHERE id = ?', [1, id], token);
    expect(approval.status).toBe(403);
    expect(paid.status).toBe(403);
  });

  it('prevents a student from approving or deleting their payment request', async () => {
    const { token, id } = await signUp('01000000104');
    const approve = await run('UPDATE payment_requests SET status = ?, rejection_reason = ?, updated_at = ? WHERE id = ?', ['approved', null, 'now', 'pr-self'], token);
    const remove = await run('DELETE FROM payment_requests WHERE student_id = ?', [id], token);
    expect(approve.status).toBe(403);
    expect(remove.status).toBe(403);
  });

  it('never returns a password hash to the browser', async () => {
    const { token, id } = await signUp('01000000097');
    const res = await run('SELECT * FROM students WHERE id = ?', [id], token);
    expect(res.status).toBe(200);
    const rows = ((await res.json()) as any).rows;
    expect(rows[0].password_hash).toBeUndefined();
    expect(rows[0].phone).toBe('01000000097');
  });

  it('never exposes the teacher password or the gate code', async () => {
    await env.DB.prepare('INSERT OR REPLACE INTO platform_settings (key, value) VALUES (?, ?)')
      .bind('teacher_password', 'super-secret')
      .run();
    const res = await run('SELECT key, value FROM platform_settings WHERE key != ?', ['']);
    expect(res.status).toBe(200);
    const rows = ((await res.json()) as any).rows as Array<{ key: string }>;
    expect(rows.some((r) => r.key === 'teacher_password')).toBe(false);
  });
});
