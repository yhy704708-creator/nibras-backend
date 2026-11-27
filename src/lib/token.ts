import { readSessionCookie } from './cookie';

/**
 * The API accepts the session token two ways:
 *
 *  - `Authorization: Bearer <jwt>` — used when the frontend and the API are on
 *    different sites (for example a workers.dev host), where browsers refuse to
 *    send a cookie on a cross-site request.
 *  - the httpOnly `__Host-` cookie — used once both hosts share a domain, which
 *    keeps the token out of JavaScript entirely.
 *
 * The same signed token backs both, so switching between them needs no change
 * to the token itself.
 */
export function readBearerToken(request: Request): string | null {
  const header = request.headers.get('Authorization');
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : null;
}

export function readToken(request: Request): { token: string; source: 'bearer' | 'cookie' } | null {
  const bearer = readBearerToken(request);
  if (bearer) return { token: bearer, source: 'bearer' };
  const cookie = readSessionCookie(request);
  if (cookie) return { token: cookie, source: 'cookie' };
  return null;
}
