import { describe, expect, it } from "vitest";
import { crossesPlayerBoundary, isPlayerPage, needsFullPageLoad } from "#shared/utils/player-pages";

describe("player pages", () => {
  it("are the /learn/ pages only", () => {
    expect(isPlayerPage("/learn/intro-sql/0190a1b2-0000-7000-8000-000000000000")).toBe(true);
    expect(isPlayerPage("/learn/intro-sql/x?from=start#top")).toBe(true);
    expect(isPlayerPage("/learning")).toBe(false);
    expect(isPlayerPage("/courses/learn")).toBe(false);
    expect(isPlayerPage("/my-learning")).toBe(false);
  });

  it("need a full page load, like the Turnstile pages", () => {
    expect(needsFullPageLoad("/learn/a/b")).toBe(true);
    expect(needsFullPageLoad("/sign-up?returnTo=/x")).toBe(true);
    expect(needsFullPageLoad("/courses/a")).toBe(false);
    expect(needsFullPageLoad("/my-learning")).toBe(false);
  });

  it("make a move between the player and any other page a full load", () => {
    expect(crossesPlayerBoundary({ from: "/courses/sql/joins", to: "/learn/sql/0190a1b2-0000-7000-8000-000000000000" })).toBe(true);
    expect(crossesPlayerBoundary({ from: "/learn/sql/0190a1b2-0000-7000-8000-000000000000", to: "/courses/sql/joins" })).toBe(true);
    expect(crossesPlayerBoundary({ from: "/learn/sql/a", to: "/learn/sql/exam" })).toBe(false);
    expect(crossesPlayerBoundary({ from: "/courses/sql/joins", to: "/courses/sql/basics" })).toBe(false);
  });
});
