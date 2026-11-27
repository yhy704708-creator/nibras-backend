import type { Env } from '../types';
import { json } from '../lib/http';

/**
 * Public configuration the frontend reads once at startup, so the AI fallback
 * endpoint and other deployment details live in the Worker instead of being
 * hardcoded in the bundle.
 */
export async function handleConfig(env: Env): Promise<Response> {
  return json({
    aiFallback: {
      url: env.AI_FALLBACK_URL || null,
      model: env.AI_FALLBACK_MODEL || null,
    },
  });
}
