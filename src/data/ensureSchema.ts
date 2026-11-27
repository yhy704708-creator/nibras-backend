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

  if (row && Number(row.found) > 0) return;

  for (const statement of SCHEMA_STATEMENTS) {
    await env.DB.prepare(statement).run();
  }
  console.log('Schema created', { statements: SCHEMA_STATEMENTS.length });
}
