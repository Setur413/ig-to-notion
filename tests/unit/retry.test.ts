import { describe, it, expect, vi } from "vitest";
import { withRetry, RetryableError, PermanentError, isRetryableStatus } from "@/lib/retry";

describe("isRetryableStatus", () => {
  it("treats 429 and 5xx as retryable", () => {
    expect(isRetryableStatus(429)).toBe(true);
    expect(isRetryableStatus(500)).toBe(true);
    expect(isRetryableStatus(503)).toBe(true);
  });

  it("does not treat 4xx (other than 408/429) as retryable", () => {
    expect(isRetryableStatus(400)).toBe(false);
    expect(isRetryableStatus(401)).toBe(false);
    expect(isRetryableStatus(404)).toBe(false);
  });
});

describe("withRetry", () => {
  it("retries on RetryableError and eventually succeeds", async () => {
    let attempts = 0;
    const result = await withRetry(
      async () => {
        attempts++;
        if (attempts < 3) throw new RetryableError("transient", 503);
        return "ok";
      },
      { baseDelayMs: 1, maxDelayMs: 2 }
    );
    expect(result).toBe("ok");
    expect(attempts).toBe(3);
  });

  it("does not retry a PermanentError", async () => {
    const fn = vi.fn().mockRejectedValue(new PermanentError("bad auth"));
    await expect(withRetry(fn, { maxAttempts: 5 })).rejects.toThrow("bad auth");
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("gives up after maxAttempts", async () => {
    const fn = vi.fn().mockRejectedValue(new RetryableError("still failing", 500));
    await expect(withRetry(fn, { maxAttempts: 3, baseDelayMs: 1, maxDelayMs: 2 })).rejects.toThrow(
      "still failing"
    );
    expect(fn).toHaveBeenCalledTimes(3);
  });
});
