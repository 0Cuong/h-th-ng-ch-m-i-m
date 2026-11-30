import { classifyError } from './errors';

export interface RetryOptions {
  maxAttempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
  isIdempotent?: boolean;
}

export function createIdempotencyKey(prefix = 'idem'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function computeBackoffDelay(attempt: number, baseDelayMs = 400, maxDelayMs = 8000): number {
  const exponential = Math.min(maxDelayMs, baseDelayMs * Math.pow(2, attempt));
  const jitter = Math.floor(Math.random() * Math.min(250, exponential * 0.25));
  return exponential + jitter;
}

export async function withRetry<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  options: RetryOptions = {},
): Promise<T> {
  const {
    maxAttempts = 3,
    baseDelayMs = 400,
    maxDelayMs = 8000,
    timeoutMs = 15000,
    signal,
    isIdempotent = true,
  } = options;

  let lastError: unknown;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    if (signal?.aborted) {
      throw new DOMException('Thao tác đã bị hủy', 'AbortError');
    }

    const attemptController = new AbortController();
    const onAbort = () => attemptController.abort();
    signal?.addEventListener('abort', onAbort, { once: true });

    const timer = setTimeout(() => attemptController.abort(), timeoutMs);

    try {
      const result = await operation(attemptController.signal);
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      return result;
    } catch (err) {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      lastError = err;

      if (signal?.aborted) throw err;

      const classified = classifyError(err);
      const canRetry = isIdempotent && classified.retryable && attempt + 1 < maxAttempts;
      if (!canRetry) {
        throw classified;
      }

      const waitMs = computeBackoffDelay(attempt, baseDelayMs, maxDelayMs);
      await new Promise<void>((resolve, reject) => {
        const waitTimer = setTimeout(() => {
          signal?.removeEventListener('abort', onWaitAbort);
          resolve();
        }, waitMs);
        const onWaitAbort = () => {
          clearTimeout(waitTimer);
          reject(new DOMException('Thao tác đã bị hủy', 'AbortError'));
        };
        signal?.addEventListener('abort', onWaitAbort, { once: true });
      });
    }
  }

  throw classifyError(lastError);
}
