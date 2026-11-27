import type { Env } from '../types';
import { HttpError, json } from '../lib/http';
import { requireAuth } from '../middleware/auth';

const DEFAULT_MEDIA_STORAGE = 'https://api-cloud-storage.yhyhyj41253.workers.dev/s/d05b4f6030584da8';
const DEFAULT_FILE_STORAGE = 'https://dark-paper-630c.umj744xom.workers.dev/';

const MAX_BYTES = 25 * 1024 * 1024;

/**
 * Uploads go through this Worker and are handed to the existing storage service,
 * so the browser only ever talks to one origin and every upload is authenticated.
 */
export async function handleUpload(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'POST') {
    throw new HttpError(405, 'method_not_allowed', 'Use POST with a multipart form');
  }

  await requireAuth(request, env, ['student', 'teacher', 'admin']);

  const kind = new URL(request.url).searchParams.get('kind') === 'document' ? 'document' : 'media';
  const target = kind === 'document'
    ? (env.FILE_STORAGE_URL || DEFAULT_FILE_STORAGE)
    : (env.MEDIA_STORAGE_URL || DEFAULT_MEDIA_STORAGE);

  let incoming: FormData;
  try {
    incoming = await request.formData();
  } catch {
    throw new HttpError(400, 'invalid_body', 'Expected multipart form data');
  }

  const file = incoming.get('file') as unknown;
  if (!file || typeof file === 'string' || typeof (file as Blob).arrayBuffer !== 'function') {
    throw new HttpError(400, 'missing_file', 'Attach the file in a "file" field');
  }
  const blob = file as File;
  if (blob.size > MAX_BYTES) {
    throw new HttpError(413, 'file_too_large', 'The file is larger than 25 MB');
  }

  const outgoing = new FormData();
  outgoing.append('file', blob, blob.name || 'upload');

  let upstream: Response;
  try {
    upstream = await fetch(target, { method: 'POST', body: outgoing });
  } catch {
    throw new HttpError(502, 'storage_unreachable', 'Could not reach the storage service');
  }

  const raw = (await upstream.text()).trim();
  if (!upstream.ok) {
    throw new HttpError(502, 'storage_failed', 'The storage service rejected the file');
  }

  let url = '';
  if (raw.startsWith('{')) {
    try {
      const parsed = JSON.parse(raw);
      url = parsed.url || parsed.storage_url || parsed.fileUrl || parsed.downloadUrl || parsed.data?.url || '';
    } catch {
      url = '';
    }
  } else if (raw.startsWith('http://') || raw.startsWith('https://')) {
    url = raw;
  }

  if (!url) throw new HttpError(502, 'storage_failed', 'The storage service returned no link');

  return json({ url, storage_url: url });
}
