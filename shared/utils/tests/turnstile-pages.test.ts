import { describe, expect, it } from "vitest";
import { isTurnstilePage } from "#shared/utils/turnstile-pages";

describe("isTurnstilePage", () => {
  it.each(["/sign-up", "/reset-password", "/verify-email?returnTo=/", "/settings#profile"])("%s needs a full page load", (path) => {
    expect(isTurnstilePage(path)).toBe(true);
  });

  it.each(["/", "/sign-in", "/courses/settings", "/settings-old"])("%s doesn't", (path) => {
    expect(isTurnstilePage(path)).toBe(false);
  });
});
