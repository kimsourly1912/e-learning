import { describe, expect, it } from "vitest";
import { isTurnstilePage } from "#shared/utils/turnstile-pages";

describe("isTurnstilePage", () => {
  it.each(["/sign-in?returnTo=/", "/sign-up", "/reset-password", "/verify-email?returnTo=/", "/sign-up#form"])("%s needs a full page load", (path) => {
    expect(isTurnstilePage(path)).toBe(true);
  });

  it.each(["/", "/settings", "/courses/sign-up", "/sign-up-old"])("%s doesn't", (path) => {
    expect(isTurnstilePage(path)).toBe(false);
  });
});
