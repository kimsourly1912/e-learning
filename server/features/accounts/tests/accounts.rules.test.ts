import { describe, expect, it } from "vitest";
import { isRecentSignIn, RECENT_SIGN_IN_MS } from "#server/features/accounts/accounts.rules";

const NOW = Date.parse("2026-12-12T00:00:00Z");

describe("isRecentSignIn", () => {
  it("is true for a sign-in within the last 24 hours", () => {
    expect(isRecentSignIn(NOW, NOW)).toBe(true);
    expect(isRecentSignIn(NOW - RECENT_SIGN_IN_MS + 1, NOW)).toBe(true);
  });

  it("is false at 24 hours and after, for an unknown time and for a time in the future", () => {
    expect(isRecentSignIn(NOW - RECENT_SIGN_IN_MS, NOW)).toBe(false);
    expect(isRecentSignIn(undefined, NOW)).toBe(false);
    expect(isRecentSignIn(Number.NaN, NOW)).toBe(false);
    expect(isRecentSignIn(NOW + 1, NOW)).toBe(false);
  });
});
