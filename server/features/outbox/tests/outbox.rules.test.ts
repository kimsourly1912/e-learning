import { describe, expect, it } from "vitest";
import { DEAD_KEEP_MS, isOutOfAttempts, OUTBOX_MAX_ATTEMPTS, outboxCleanupCutoffs, retryDelayMs, SENT_KEEP_MS } from "#server/features/outbox/outbox.rules";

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

describe("outbox cleanup cutoffs", () => {
  it("keeps sent messages 7 days and dead ones 30 (owner's decision, M13)", () => {
    const day = 24 * 60 * 60 * 1000;
    expect(SENT_KEEP_MS).toBe(7 * day);
    expect(DEAD_KEEP_MS).toBe(30 * day);
    expect(outboxCleanupCutoffs(100 * day)).toEqual({ sentBefore: 93 * day, deadCreatedBefore: 70 * day });
  });
});
