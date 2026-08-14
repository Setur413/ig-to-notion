export class PermanentError extends Error {
  readonly permanent = true;
}

export class RetryableError extends Error {
  readonly retryable = true;
  constructor(message: string, readonly status?: number) {
    super(message);
  }
}

/** HTTP statuses worth retrying: rate limiting and transient server errors. */
export function isRetryableStatus(status: number): boolean {
  return status === 429 || status === 408 || (status >= 500 && status <= 599);
}

interface RetryOptions {
  maxAttempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  onAttemptFailed?: (attempt: number, err: unknown) => void;
}

/**
 * Retries `fn` with exponential backoff + jitter. Only retries when the
 * thrown error is a RetryableError (or has `.retryable === true`); anything
 * else — including PermanentError (auth failures, bad requests) — fails fast.
 */
export async function withRetry<T>(fn: () => Promise<T>, opts: RetryOptions = {}): Promise<T> {
  const { maxAttempts = 4, baseDelayMs = 500, maxDelayMs = 15_000, onAttemptFailed } = opts;

  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      onAttemptFailed?.(attempt, err);

      const retryable = (err as { retryable?: boolean } | undefined)?.retryable === true;
      if (!retryable || attempt === maxAttempts) {
        throw err;
      }

      const exponential = Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1));
      const jitter = Math.random() * exponential * 0.3;
      await sleep(exponential + jitter);
    }
  }
  throw lastErr;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
