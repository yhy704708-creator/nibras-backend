import type { AuthedUser, Env, Role } from '../types';
import { HttpError } from '../lib/http';
import { readSessionCookie } from '../lib/cookie';
import { verifyJwt } from '../lib/jwt';

export async function requireAuth(request: Request, env: Env, roles?: Role[]): Promise<AuthedUser> {
  const secret = env.JWT_SECRET;
  if (!secret) throw new HttpError(500, 'server_misconfigured', 'JWT_SECRET is not set');

  const token = readSessionCookie(request);
  if (!token) throw new HttpError(401, 'unauthenticated', 'No session cookie');

  let claims;
  try {
    claims = await verifyJwt(token, secret);
  } catch {
    throw new HttpError(401, 'unauthenticated', 'Session is invalid or expired');
  }

  // A revoked token stays revoked until it would have expired anyway.
  const revoked = await env.KV.get(`revoked:${claims.jti}`);
  if (revoked) throw new HttpError(401, 'unauthenticated', 'Session was revoked');

  if (roles && !roles.includes(claims.role)) {
    throw new HttpError(403, 'forbidden', 'This account cannot use this endpoint');
  }

  return { id: claims.sub, role: claims.role, jti: claims.jti };
}
