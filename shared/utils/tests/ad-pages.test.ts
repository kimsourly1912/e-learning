import { describe, expect, it } from "vitest";
import { crossesAdBoundary, isAdPage, needsFullLoad } from "#shared/utils/ad-pages";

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

  it("load a new document when ads are on and the move crosses the boundary, never on the first load", () => {
    const adsOn = "ca-pub-1234567890123456";
    expect(needsFullLoad({ from: "/", to: "/learn/intro-sql/exam", firstLoad: false, adsenseClient: adsOn })).toBe(true);
    expect(needsFullLoad({ from: "/settings", to: "/courses/intro-sql", firstLoad: false, adsenseClient: adsOn })).toBe(true);
    expect(needsFullLoad({ from: "/courses", to: "/courses/intro-sql", firstLoad: false, adsenseClient: adsOn })).toBe(false);
    expect(needsFullLoad({ from: "/", to: "/learn/intro-sql/exam", firstLoad: true, adsenseClient: adsOn })).toBe(false);
    for (const off of ["", undefined, "ca-pub-123"]) {
      expect(needsFullLoad({ from: "/", to: "/my-learning", firstLoad: false, adsenseClient: off }), String(off)).toBe(false);
    }
  });
});
