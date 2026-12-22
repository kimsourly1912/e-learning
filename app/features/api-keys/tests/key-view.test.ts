import { describe, expect, it } from "vitest";
import { API_KEY_SCOPES } from "#shared/api-keys";
import { isExpired, lastUsedText, startText } from "~/features/api-keys/utils/key-view";
import { SCOPE_LABELS, apiKeyErrorMessage, scopeLabel } from "~/features/api-keys/utils/messages";

describe("isExpired", () => {
  const now = Date.UTC(2026, 11, 19);
  it("is true once the expiry has passed or arrived, false before it", () => {
    expect(isExpired({ key: { expiresAt: now - 1 }, now })).toBe(true);
    expect(isExpired({ key: { expiresAt: now }, now })).toBe(true);
    expect(isExpired({ key: { expiresAt: now + 1 }, now })).toBe(false);
  });
});

describe("key list wording", () => {
  it("says Never for a key that was never used", () => {
    expect(lastUsedText({ lastUsedAt: null })).toBe("Never");
    expect(lastUsedText({ lastUsedAt: Date.UTC(2026, 11, 19, 12) })).not.toBe("Never");
  });

  it("shows the first characters with an ellipsis, or a dash without them", () => {
    expect(startText({ start: "el_ab12cd" })).toBe("el_ab12cd…");
    expect(startText({ start: null })).toBe("—");
  });

  it("has plain words for every scope", () => {
    expect(Object.keys(SCOPE_LABELS).sort()).toEqual([...API_KEY_SCOPES].sort());
    expect(scopeLabel("course:import")).toBe("Import as new draft");
    expect(scopeLabel("course:replace")).toBe("Replace drafts");
  });

  it("has its own message for each code the key procedures answer", () => {
    const codes = ["REAUTH_REQUIRED", "API_KEY_LIMIT", "API_KEY_NOT_FOUND", "VALIDATION_FAILED", "UNAUTHENTICATED"];
    expect(new Set(codes.map(apiKeyErrorMessage)).size).toBe(codes.length);
    expect(apiKeyErrorMessage("API_KEY_LIMIT")).toContain("Revoke a key first");
    expect(apiKeyErrorMessage("REAUTH_REQUIRED")).toContain("Sign in again, then make the key");
  });
});
