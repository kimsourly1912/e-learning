import { describe, expect, it } from "vitest";
import { crossesAdBoundary, isAdPage } from "#shared/utils/ad-pages";

describe("ad pages", () => {
  it("are home, the catalog and a course page only", () => {
    expect(isAdPage("/")).toBe(true);
    expect(isAdPage("/?q=sql")).toBe(true);
    expect(isAdPage("/courses")).toBe(true);
    expect(isAdPage("/courses?category=data")).toBe(true);
    expect(isAdPage("/courses/intro-sql")).toBe(true);
    expect(isAdPage("/courses/intro-sql#reviews")).toBe(true);
  });

  it("never include learning, verify, legal or signed-in pages", () => {
    for (const path of [
      "/learn/intro-sql/0190a1b2-0000-7000-8000-000000000000",
      "/learn/intro-sql/exam",
      "/verify/abcdefghijklmnopqrstuv",
      "/privacy",
      "/terms",
      "/my-learning",
      "/leaderboard",
      "/settings",
      "/sign-in",
      "/author",
      "/courses/intro-sql/extra",
      "/courses/",
      "/coursesx",
    ]) {
      expect(isAdPage(path), path).toBe(false);
    }
  });

  it("make a move between an ad page and any other page a full page load", () => {
    expect(crossesAdBoundary("/courses/a", "/my-learning")).toBe(true);
    expect(crossesAdBoundary("/leaderboard", "/")).toBe(true);
    expect(crossesAdBoundary("/", "/courses/a")).toBe(false);
    expect(crossesAdBoundary("/my-learning", "/leaderboard")).toBe(false);
  });
});
