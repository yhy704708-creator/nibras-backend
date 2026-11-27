import type { SessionClaims } from '../types';
import { base64UrlDecodeString, base64UrlEncodeString, bytesToBase64Url, timingSafeEqual } from './base64url';

const HEADER = base64UrlEncodeString(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));

async function hmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
}

async function sign(data: string, secret: string): Promise<Uint8Array> {
  const key = await hmacKey(secret);
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data));
  return new Uint8Array(signature);
}

export async function signJwt(
  claims: Omit<SessionClaims, 'iat' | 'exp' | 'jti'>,
  secret: string,
  ttlSeconds: number,
): Promise<{ token: string; claims: SessionClaims }> {
  const iat = Math.floor(Date.now() / 1000);
  const full: SessionClaims = {
    ...claims,
    jti: crypto.randomUUID(),
    iat,
    exp: iat + ttlSeconds,
  };
  const payload = base64UrlEncodeString(JSON.stringify(full));
  const unsigned = `${HEADER}.${payload}`;
  const signature = bytesToBase64Url(await sign(unsigned, secret));
  return { token: `${unsigned}.${signature}`, claims: full };
}

export async function verifyJwt(token: string, secret: string): Promise<SessionClaims> {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('malformed token');
  const [header, payload, signature] = parts;
  if (header !== HEADER) throw new Error('unexpected header');

  const expected = await sign(`${header}.${payload}`, secret);
  const actual = new Uint8Array(
    atob(signature.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (signature.length % 4)) % 4))
      .split('')
      .map((c) => c.charCodeAt(0)),
  );
  if (!timingSafeEqual(expected, actual)) throw new Error('bad signature');

  const claims = JSON.parse(base64UrlDecodeString(payload)) as SessionClaims;
  if (typeof claims.exp !== 'number' || claims.exp * 1000 < Date.now()) throw new Error('expired');
  if (!claims.sub || !claims.role) throw new Error('incomplete claims');
  return claims;
}
