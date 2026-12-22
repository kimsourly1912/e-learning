import { describe, expect, it } from "vitest";
import { adsenseSlot, crossesAdBoundary, isAdPage, needsFullLoad } from "#shared/utils/ad-pages";

describe("ad pages", () => {
  it("are home, the catalog, a course page and a public document lesson page only", () => {
    expect(isAdPage("/")).toBe(true);
    expect(isAdPage("/?q=sql")).toBe(true);
    expect(isAdPage("/courses")).toBe(true);
    expect(isAdPage("/courses?category=data")).toBe(true);
    expect(isAdPage("/courses/intro-sql")).toBe(true);
    expect(isAdPage("/courses/intro-sql#reviews")).toBe(true);
    expect(isAdPage("/courses/intro-sql/select-basics")).toBe(true);
    expect(isAdPage("/courses/intro-sql/select-basics?x=1#joins")).toBe(true);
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
      "/courses/intro-sql/lesson/extra",
      "/courses/",
      "/coursesx",
    ]) {
      expect(isAdPage(path), path).toBe(false);
    }
  });

  it("make a move between an ad page and any other page a full page load", () => {
    expect(crossesAdBoundary({ from: "/courses/a", to: "/my-learning" })).toBe(true);
    expect(crossesAdBoundary({ from: "/leaderboard", to: "/" })).toBe(true);
    expect(crossesAdBoundary({ from: "/", to: "/courses/a" })).toBe(false);
    expect(crossesAdBoundary({ from: "/my-learning", to: "/leaderboard" })).toBe(false);
    // M16: the public lesson page and the player are on opposite sides.
    expect(crossesAdBoundary({ from: "/courses/a/notes", to: "/learn/a/0190a1b2-0000-7000-8000-000000000000" })).toBe(true);
    expect(crossesAdBoundary({ from: "/courses/a", to: "/courses/a/notes" })).toBe(false);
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

  it("accept only a 10 digit ad unit id", () => {
    expect(adsenseSlot("1234567890")).toBe("1234567890");
    for (const bad of ["", "123", "12345678901", "abcdefghij", undefined, 1234567890]) {
      expect(adsenseSlot(bad), String(bad)).toBeUndefined();
    }
  });
});
