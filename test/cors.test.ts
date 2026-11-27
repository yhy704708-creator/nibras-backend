import { SELF } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';

const BASE = 'https://nibras.test';

function preflight(origin: string, requestHeaders: string) {
  return SELF.fetch(`${BASE}/api/auth/register`, {
    method: 'OPTIONS',
    headers: {
      Origin: origin,
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': requestHeaders,
    },
  });
}

describe('cross-origin preflight', () => {
  it('lets the site send the Authorization header', async () => {
    const res = await preflight('https://al-nebras.xyz.ci', 'authorization,content-type');
    expect(res.status).toBe(204);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('https://al-nebras.xyz.ci');
    expect((res.headers.get('Access-Control-Allow-Headers') || '').toLowerCase()).toContain('authorization');
  });

  it('lets a Pages preview deployment through', async () => {
    const res = await preflight('https://nibras-frontend.pages.dev', 'authorization,content-type');
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('https://nibras-frontend.pages.dev');
  });

  it('still refuses an unrelated origin', async () => {
    const res = await preflight('https://evil.example', 'authorization');
    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });

  it('returns the token header on the real response too', async () => {
    const res = await SELF.fetch(`${BASE}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://al-nebras.xyz.ci' },
      body: JSON.stringify({ phone: '01000000000', password: 'x' }),
    });
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('https://al-nebras.xyz.ci');
  });
});
