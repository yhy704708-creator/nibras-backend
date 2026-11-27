import type { Env } from '../types';

export class HttpError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function json(data: unknown, status = 200, headers: HeadersInit = {}): Response {
  const h = new Headers(headers);
  h.set('Content-Type', 'application/json; charset=utf-8');
  return new Response(JSON.stringify(data), { status, headers: h });
}

export function errorResponse(status: number, code: string, message: string, details?: unknown): Response {
  return json({ error: { code, message, details } }, status);
}

function allowedOrigins(env: Env): string[] {
  return (env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
}

/** Cloudflare Pages preview deployments of this project. */
const PAGES_PREVIEW = /^https:\/\/[a-z0-9-]+\.pages\.dev$/;

function isAllowedOrigin(origin: string, env: Env): boolean {
  return allowedOrigins(env).includes(origin) || PAGES_PREVIEW.test(origin);
}

/** Exact-origin CORS. Credentials are allowed, so we never reflect arbitrary origins. */
export function corsHeaders(request: Request, env: Env): Headers {
  const headers = new Headers();
  const origin = request.headers.get('Origin');
  if (origin && isAllowedOrigin(origin, env)) {
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Access-Control-Allow-Credentials', 'true');
    headers.set('Vary', 'Origin');
  }
  headers.set('Access-Control-Allow-Methods', 'GET,POST,PATCH,PUT,DELETE,OPTIONS');
  // The browser sends the signed token in an Authorization header, so it has to
  // survive the preflight. Anything the caller actually asks for is echoed back.
  const requested = request.headers.get('Access-Control-Request-Headers');
  headers.set('Access-Control-Allow-Headers', requested && requested.trim() ? requested : 'Content-Type, Authorization');
  // Kept short: a long cache would keep an outdated preflight in browsers for a day.
  headers.set('Access-Control-Max-Age', '600');
  return headers;
}

export function preflight(request: Request, env: Env): Response {
  return new Response(null, { status: 204, headers: corsHeaders(request, env) });
}

export function withCors(response: Response, request: Request, env: Env): Response {
  const headers = new Headers(response.headers);
  corsHeaders(request, env).forEach((value, key) => headers.set(key, value));
  return new Response(response.body, { status: response.status, headers });
}

export async function readJson<T = Record<string, unknown>>(request: Request): Promise<T> {
  const contentType = request.headers.get('Content-Type') || '';
  if (!contentType.includes('application/json')) {
    throw new HttpError(415, 'unsupported_media_type', 'Content-Type must be application/json');
  }
  try {
    return (await request.json()) as T;
  } catch {
    throw new HttpError(400, 'invalid_json', 'Request body is not valid JSON');
  }
}

export function requireString(value: unknown, field: string, { min = 1, max = 500 } = {}): string {
  if (typeof value !== 'string') {
    throw new HttpError(422, 'validation_error', `${field} is required`, { field });
  }
  const trimmed = value.trim();
  if (trimmed.length < min || trimmed.length > max) {
    throw new HttpError(422, 'validation_error', `${field} must be between ${min} and ${max} characters`, { field });
  }
  return trimmed;
}

export function optionalString(value: unknown, field: string, max = 5000): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') {
    throw new HttpError(422, 'validation_error', `${field} must be a string`, { field });
  }
  const trimmed = value.trim();
  if (trimmed.length > max) {
    throw new HttpError(422, 'validation_error', `${field} is too long`, { field });
  }
  return trimmed;
}

export function requireOneOf<T extends string>(value: unknown, field: string, allowed: readonly T[]): T {
  if (typeof value !== 'string' || !allowed.includes(value as T)) {
    throw new HttpError(422, 'validation_error', `${field} must be one of: ${allowed.join(', ')}`, { field });
  }
  return value as T;
}

/** Egyptian mobile numbers, tolerant of spaces, dashes and a +20 prefix. */
export function normalizePhone(raw: string): string {
  const digits = raw.replace(/[\s\-()]/g, '');
  const withoutPrefix = digits.replace(/^\+?20/, '0');
  return withoutPrefix;
}

export function requirePhone(value: unknown, field: string): string {
  const raw = requireString(value, field, { min: 6, max: 30 });
  const phone = normalizePhone(raw);
  if (!/^0?\d{9,12}$/.test(phone)) {
    throw new HttpError(422, 'validation_error', `${field} is not a valid phone number`, { field });
  }
  return phone;
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function newId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '')}`;
}
