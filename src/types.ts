export interface Env {
  DB: D1Database;
  KV: KVNamespace;
  ENVIRONMENT?: string;
  JWT_SECRET?: string;
  PBKDF2_ITERATIONS?: string;
  ALLOWED_ORIGINS?: string;
  /** "false" restores the manual review queue for new students. */
  AUTO_APPROVE_STUDENTS?: string;
  MEDIA_STORAGE_URL?: string;
  FILE_STORAGE_URL?: string;
  AI_FALLBACK_URL?: string;
  AI_FALLBACK_MODEL?: string;
  AUTO_MIGRATE?: string;
}

export type Role = 'student' | 'teacher' | 'admin';

export interface SessionClaims {
  sub: string;
  role: Role;
  jti: string;
  iat: number;
  exp: number;
}

export interface AuthedUser {
  id: string;
  role: Role;
  jti: string;
}
