import {
  DEV_USER_EMAIL_HEADER,
  getDevUserEmail,
  isDevAuthBypassEnabled,
} from './dev-auth';
import { getFreshIdToken } from './firebase';

export class ApiError extends Error {
  status: number;
  code?: string;
  payload?: Record<string, unknown>;
  constructor(
    message: string,
    status: number,
    code?: string,
    payload?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.payload = payload;
  }
}

export const API_TIMEOUT_MS = 30_000;

export interface ApiRequestOptions extends RequestInit {
  timeoutMs?: number;
  bearerToken?: string | null;
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {}
): Promise<T> {
  const {
    timeoutMs = API_TIMEOUT_MS,
    bearerToken,
    signal: externalSignal,
    ...fetchOptions
  } = options;

  const headers = new Headers(fetchOptions.headers || {});
  if (isDevAuthBypassEnabled()) {
    if (!headers.has(DEV_USER_EMAIL_HEADER)) {
      headers.set(DEV_USER_EMAIL_HEADER, getDevUserEmail());
    }
  } else {
    const token = bearerToken !== undefined ? bearerToken : await getFreshIdToken(timeoutMs);
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  }
  if (
    fetchOptions.body &&
    !(fetchOptions.body instanceof FormData) &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json');
  }

  const controller = new AbortController();
  let didTimeout = false;

  const onExternalAbort = () => {
    controller.abort(externalSignal?.reason);
  };
  if (externalSignal) {
    if (externalSignal.aborted) {
      throw new ApiError('Request was cancelled.', 0, 'ABORTED');
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const timer = setTimeout(() => {
    didTimeout = true;
    controller.abort();
  }, timeoutMs);

  let res: Response;
  try {
    res = await fetch(path, {
      ...fetchOptions,
      headers,
      signal: controller.signal,
    });
  } catch (err) {
    if (didTimeout) {
      throw new ApiError(
        `Server verification request to ${path} timed out after ${Math.round(timeoutMs / 1000)}s (HTTP 408).`,
        408,
        'REQUEST_TIMEOUT'
      );
    }
    if (externalSignal?.aborted) {
      throw new ApiError('Request was cancelled.', 0, 'ABORTED');
    }
    const detail = err instanceof Error ? err.message : 'Network request failed.';
    throw new ApiError(`Network error contacting ${path}: ${detail}`, 0, 'NETWORK_ERROR');
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }

  const contentType = res.headers.get('content-type') || '';

  if (!res.ok) {
    let errMsg = `Request failed (HTTP ${res.status})`;
    let errCode: string | undefined;
    let errPayload: Record<string, unknown> | undefined;
    if (contentType.includes('application/json')) {
      const data = (await res.json().catch(() => null)) as
        | (Record<string, unknown> & { error?: string; code?: string })
        | null;
      if (data) {
        errPayload = data;
        if (data.error) errMsg = data.error;
        if (data.code) errCode = data.code;
      }
    }
    throw new ApiError(errMsg, res.status, errCode, errPayload);
  }

  if (contentType.includes('application/json')) {
    return (await res.json()) as T;
  }
  return undefined as T;
}

export async function downloadAuthenticatedFile(
  path: string,
  fallbackFilename: string
): Promise<void> {
  const headers = new Headers();
  if (isDevAuthBypassEnabled()) {
    headers.set(DEV_USER_EMAIL_HEADER, getDevUserEmail());
  } else {
    const token = await getFreshIdToken();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  }
  const res = await fetch(path, { headers });
  if (!res.ok) {
    const contentType = res.headers.get('content-type') || '';
    let errMsg = `Download failed (HTTP ${res.status})`;
    let errCode: string | undefined;
    if (contentType.includes('application/json')) {
      const data = (await res.json().catch(() => null)) as {
        error?: string;
        code?: string;
      } | null;
      if (data?.error) errMsg = data.error;
      if (data?.code) errCode = data.code;
    }
    throw new ApiError(errMsg, res.status, errCode);
  }

  const disposition = res.headers.get('content-disposition') || '';
  const match = /filename="([^"]+)"/.exec(disposition);
  const filename = match?.[1] || fallbackFilename;

  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
