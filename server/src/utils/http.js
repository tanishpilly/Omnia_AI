import { redactSecrets } from '../config/env.js';

export class ProviderError extends Error {
  constructor(message, { code = 'PROVIDER_ERROR', status = 502, providerId = null, model = null, retryable = false, cause = null } = {}) {
    super(redactSecrets(message));
    this.name = 'ProviderError';
    this.code = code;
    this.status = status;
    this.providerId = providerId;
    this.model = model;
    this.retryable = retryable;
    if (cause) this.cause = cause;
  }
}

export async function fetchWithTimeout(url, options = {}, timeoutMs = 45000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...options,
      signal: controller.signal,
    });
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw new ProviderError(`Request timed out after ${timeoutMs}ms`, {
        code: 'TIMEOUT',
        status: 504,
        retryable: true,
        cause: err,
      });
    }
    throw new ProviderError(`Network failure: ${err?.message || 'Unknown error'}`, {
      code: 'NETWORK_ERROR',
      status: 502,
      retryable: true,
      cause: err,
    });
  } finally {
    clearTimeout(timer);
  }
}

export async function parseJsonSafe(response) {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text.slice(0, 500) };
  }
}

export function mapHttpError(response, payload, providerId, model) {
  const status = response.status;
  const remoteMsg =
    payload?.error?.message ||
    payload?.message ||
    (typeof payload?.error === 'string' ? payload.error : null) ||
    payload?.raw ||
    `HTTP ${status} from ${providerId}`;

  if (status === 401 || status === 403) {
    return new ProviderError(`${providerId} authentication failed: ${remoteMsg}`, {
      code: 'AUTH_ERROR',
      status: 401,
      providerId,
      model,
      retryable: false,
    });
  }
  if (status === 404) {
    return new ProviderError(`Model "${model}" or endpoint not found on ${providerId}: ${remoteMsg}`, {
      code: 'MODEL_NOT_FOUND',
      status: 404,
      providerId,
      model,
      retryable: false,
    });
  }
  if (status === 429) {
    return new ProviderError(`${providerId} rate limit exceeded: ${remoteMsg}`, {
      code: 'RATE_LIMIT',
      status: 429,
      providerId,
      model,
      retryable: true,
    });
  }
  if (status >= 500) {
    return new ProviderError(`${providerId} service error (${status}): ${remoteMsg}`, {
      code: 'UPSTREAM_ERROR',
      status: 502,
      providerId,
      model,
      retryable: true,
    });
  }
  return new ProviderError(`${providerId} rejected request (${status}): ${remoteMsg}`, {
    code: 'BAD_UPSTREAM_REQUEST',
    status: 400,
    providerId,
    model,
    retryable: false,
  });
}
