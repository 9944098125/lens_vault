import { EmbeddingError } from './embedding-errors.js';

export interface EmbeddingRetryOptions {
  maxRetries: number;
  baseDelayMs: number;
  sleep?: (ms: number) => Promise<void>;
}

const MAX_BACKOFF_DELAY_MS = 30_000;

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export function computeRetryDelayMs(attempt: number, baseDelayMs: number): number {
  const exponential = baseDelayMs * 2 ** attempt;
  const bounded = Math.min(exponential, MAX_BACKOFF_DELAY_MS);
  const jitter = Math.floor(bounded * 0.1 * ((attempt % 3) + 1) * 0.33);
  return Math.min(bounded + jitter, MAX_BACKOFF_DELAY_MS);
}

/**
 * Executes a provider call with bounded exponential backoff on transient retryable errors
 * (e.g., HTTP 429 rate limits, request timeouts, and 5xx outages) while failing fast
 * on permanent validation or authentication errors.
 */
export async function executeWithEmbeddingRetry<T>(
  operation: () => Promise<T>,
  options: EmbeddingRetryOptions,
): Promise<T> {
  const sleepFn = options.sleep ?? defaultSleep;
  const maxRetries = Math.max(0, options.maxRetries);

  for (let attempt = 0; ; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      const isRetryable = error instanceof EmbeddingError && error.isRetryable;
      if (!isRetryable || attempt >= maxRetries) {
        throw error;
      }

      const delayMs = computeRetryDelayMs(attempt, options.baseDelayMs);
      await sleepFn(delayMs);
    }
  }
}
