import { describe, expect, it } from "vitest";
import {
  isRetryablePublishFailure,
  nextRetryPublishAt,
  shouldRetryScheduledPublish
} from "./publish-retry.js";

describe("publish retry helpers", () => {
  it("treats rate limits as retryable", () => {
    expect(isRetryablePublishFailure("RATE_LIMITED")).toBe(true);
  });

  it("treats auth errors as non retryable", () => {
    expect(isRetryablePublishFailure("AUTH_ERROR")).toBe(false);
    expect(isRetryablePublishFailure("VALIDATION_FAILED")).toBe(false);
  });

  it("schedules backoff after first and second failures", () => {
    const now = Date.parse("2026-01-01T12:00:00.000Z");
    expect(nextRetryPublishAt(1, now)).toBe("2026-01-01T12:05:00.000Z");
    expect(nextRetryPublishAt(2, now)).toBe("2026-01-01T12:30:00.000Z");
    expect(nextRetryPublishAt(3, now)).toBeNull();
  });

  it("allows retry only while under max attempts and error is retryable", () => {
    expect(shouldRetryScheduledPublish(1, "RATE_LIMITED")).toBe(true);
    expect(shouldRetryScheduledPublish(2, "RATE_LIMITED")).toBe(true);
    expect(shouldRetryScheduledPublish(3, "RATE_LIMITED")).toBe(false);
    expect(shouldRetryScheduledPublish(1, "AUTH_ERROR")).toBe(false);
  });
});
