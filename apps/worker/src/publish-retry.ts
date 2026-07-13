export const MAX_SCHEDULED_PUBLISH_ATTEMPTS = 3;

/** Backoff after attempt 1 and 2 fail (ms): +5 min, then +30 min. */
export const SCHEDULED_PUBLISH_RETRY_BACKOFF_MS = [5 * 60 * 1000, 30 * 60 * 1000] as const;

const NON_RETRYABLE_ERROR_CODES = new Set([
  "AUTH_ERROR",
  "VALIDATION_FAILED",
  "RECONNECT_REQUIRED",
  "TOKEN_EXPIRED",
  "TOKEN_MISSING",
  "TOKEN_REFRESH_UNAVAILABLE",
  "TOKEN_REFRESH_FAILED",
  "LINKEDIN_CREDENTIALS_MISSING",
  "META_CREDENTIALS_MISSING",
  "ACCOUNT_REQUIRED"
]);

const RETRYABLE_ERROR_CODES = new Set(["RATE_LIMITED", "PUBLISHING_EXCEPTION", "PUBLISH_EXECUTION_FAILED", "THREADS_API_ERROR"]);

export function isRetryablePublishFailure(errorCode?: string | null): boolean {
  if (!errorCode) {
    return false;
  }
  if (NON_RETRYABLE_ERROR_CODES.has(errorCode)) {
    return false;
  }
  return RETRYABLE_ERROR_CODES.has(errorCode);
}

export function nextRetryPublishAt(attemptCount: number, now = Date.now()): string | null {
  const backoffIndex = attemptCount - 1;
  if (backoffIndex < 0 || backoffIndex >= SCHEDULED_PUBLISH_RETRY_BACKOFF_MS.length) {
    return null;
  }
  return new Date(now + SCHEDULED_PUBLISH_RETRY_BACKOFF_MS[backoffIndex]!).toISOString();
}

export function shouldRetryScheduledPublish(attemptCount: number, errorCode?: string | null): boolean {
  return attemptCount < MAX_SCHEDULED_PUBLISH_ATTEMPTS && isRetryablePublishFailure(errorCode);
}
