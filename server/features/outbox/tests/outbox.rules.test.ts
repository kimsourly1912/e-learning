import { describe, expect, it } from "vitest";
import { isOutOfAttempts, OUTBOX_MAX_ATTEMPTS, retryDelayMs } from "#server/features/outbox/outbox.rules";

describe("outbox retry rules", () => {
  it("doubles the wait from one minute", () => {
    expect(retryDelayMs(1)).toBe(60_000);
    expect(retryDelayMs(2)).toBe(120_000);
    expect(retryDelayMs(3)).toBe(240_000);
  });

  it("never waits more than 6 hours", () => {
    expect(retryDelayMs(30)).toBe(6 * 60 * 60 * 1000);
  });

  it("gives up after the last attempt", () => {
    expect(isOutOfAttempts(OUTBOX_MAX_ATTEMPTS - 1)).toBe(false);
    expect(isOutOfAttempts(OUTBOX_MAX_ATTEMPTS)).toBe(true);
  });
});
