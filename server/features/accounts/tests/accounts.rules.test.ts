import { describe, expect, it } from "vitest";
import { isRecentSignIn, RECENT_SIGN_IN_MS } from "#server/features/accounts/accounts.rules";

const NOW = Date.parse("2026-12-12T00:00:00Z");

describe("isRecentSignIn", () => {
  it("is true for a sign-in within the last 24 hours", () => {
    expect(isRecentSignIn({ signedInAt: NOW, now: NOW })).toBe(true);
    expect(isRecentSignIn({ signedInAt: NOW - RECENT_SIGN_IN_MS + 1, now: NOW })).toBe(true);
  });

  it("is false at 24 hours and after, for an unknown time and for a time in the future", () => {
    expect(isRecentSignIn({ signedInAt: NOW - RECENT_SIGN_IN_MS, now: NOW })).toBe(false);
    expect(isRecentSignIn({ signedInAt: undefined, now: NOW })).toBe(false);
    expect(isRecentSignIn({ signedInAt: Number.NaN, now: NOW })).toBe(false);
    expect(isRecentSignIn({ signedInAt: NOW + 1, now: NOW })).toBe(false);
  });
});
