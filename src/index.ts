import type { Env } from './types';
import { HttpError, errorResponse, preflight, withCors } from './lib/http';
import { handleAuth } from './routes/auth';
import { handleConfig } from './routes/config';
import { handleHealth } from './routes/health';

async function route(request: Request, env: Env): Promise<Response> {
  const { pathname } = new URL(request.url);
  const method = request.method;

  if (pathname === '/api/health' && method === 'GET') return handleHealth(env);
  if (pathname === '/api/config' && method === 'GET') return handleConfig(env);
  if (pathname.startsWith('/api/auth/')) return handleAuth(request, env, pathname);

  throw new HttpError(404, 'not_found', `No route for ${method} ${pathname}`);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === 'OPTIONS') return preflight(request, env);

    try {
      const response = await route(request, env);
      return withCors(response, request, env);
    } catch (error) {
      if (error instanceof HttpError) {
        return withCors(errorResponse(error.status, error.code, error.message, error.details), request, env);
      }
      console.error('Unhandled error', error);
      return withCors(
        errorResponse(500, 'internal_error', 'Something went wrong on our side'),
        request,
        env,
      );
    }
  },
} satisfies ExportedHandler<Env>;
