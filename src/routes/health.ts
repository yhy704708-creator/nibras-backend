import type { Env } from '../types';
import { json } from '../lib/http';

export async function handleHealth(env: Env): Promise<Response> {
  let database: 'ok' | 'error' = 'ok';
  try {
    await env.DB.prepare('SELECT 1 AS ok').first();
  } catch {
    database = 'error';
  }

  let keyValue: 'ok' | 'error' = 'ok';
  try {
    await env.KV.get('healthcheck');
  } catch {
    keyValue = 'error';
  }

  const ok = database === 'ok' && keyValue === 'ok';
  return json(
    {
      ok,
      environment: env.ENVIRONMENT || 'unknown',
      bindings: { DB: database, KV: keyValue },
      time: new Date().toISOString(),
    },
    ok ? 200 : 503,
  );
}
