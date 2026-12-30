import { describe, expect, it } from "vitest";
import { adsenseSlot, crossesAdBoundary, isAdPage, needsFullLoad } from "#shared/utils/ad-pages";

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
      "/courses/intro-sql/select-basics",
      "/courses/intro-sql/select-basics?x=1#joins",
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
    // Every lesson page is on the side without ads (decision 0083).
    expect(crossesAdBoundary({ from: "/courses/a/notes", to: "/learn/a/0190a1b2-0000-7000-8000-000000000000" })).toBe(false);
    expect(crossesAdBoundary({ from: "/courses/a", to: "/courses/a/notes" })).toBe(true);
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

  it("load a new document for a move onto a page with the Turnstile check, ads on or off", () => {
    for (const adsenseClient of ["ca-pub-1234567890123456", ""]) {
      const load = (from: string, to: string, firstLoad = false) => needsFullLoad({ from, to, firstLoad, adsenseClient });
      expect(load("/my-learning", "/sign-in?returnTo=%2Fmy-learning")).toBe(true);
      expect(load("/sign-in", "/sign-up")).toBe(true);
      // The page itself: a changed query keeps the document. Off it: nothing to allow.
      expect(load("/sign-in?returnTo=/a", "/sign-in?returnTo=/b")).toBe(false);
      expect(load("/sign-in", "/my-learning")).toBe(false);
      expect(load("/", "/sign-in", true)).toBe(false);
    }
  });

  it("load a new document for a move onto a lesson page or the exam from any other page, ads on or off", () => {
    const reading = "/courses/a/notes?x=1#joins";
    const player = "/learn/a/0190a1b2-0000-7000-8000-000000000000";
    const exam = "/learn/a/exam";
    for (const adsenseClient of ["ca-pub-1234567890123456", ""]) {
      const load = (from: string, to: string, firstLoad = false) => needsFullLoad({ from, to, firstLoad, adsenseClient });
      for (const to of [reading, player, exam]) {
        for (const from of ["/", "/courses", "/courses/a", "/my-learning", "/sign-in", "/leaderboard"]) {
          expect(load(from, to), `${from} to ${to}, ads "${adsenseClient}"`).toBe(true);
          expect(load(from, to, true), `first load of ${to}`).toBe(false);
        }
        for (const from of [reading, player, exam]) expect(load(from, to), `${from} to ${to}, ads "${adsenseClient}"`).toBe(false);
        // Off a lesson page: only the ad page boundary asks for a new document.
        expect(load(to, "/my-learning")).toBe(false);
        expect(load(to, "/courses/a")).toBe(adsenseClient !== "");
      }
    }
  });

  it("accept only a 10 digit ad unit id", () => {
    expect(adsenseSlot("1234567890")).toBe("1234567890");
    for (const bad of ["", "123", "12345678901", "abcdefghij", undefined, 1234567890]) {
      expect(adsenseSlot(bad), String(bad)).toBeUndefined();
    }
  });
});
