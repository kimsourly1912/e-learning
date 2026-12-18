import * as v from "valibot";
import { describe, expect, it } from "vitest";
import { formatDuration, hiddenSlugFromTitle, parseVideoLink, slugFromTitle, slugSchema, videoSchema } from "#shared/courses";

describe("parseVideoLink", () => {
  it("reads YouTube and Vimeo links and bare ids", () => {
    const youtube = { source: "youtube", ref: "dQw4w9WgXcQ" };
    for (const link of [
      "dQw4w9WgXcQ",
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10",
      "https://youtu.be/dQw4w9WgXcQ?si=abc",
      "https://www.youtube.com/embed/dQw4w9WgXcQ",
      "https://youtube.com/shorts/dQw4w9WgXcQ",
      "https://m.youtube.com/watch?v=dQw4w9WgXcQ",
    ]) expect(parseVideoLink(link)).toEqual(youtube);
    for (const link of ["https://vimeo.com/76979871", "https://player.vimeo.com/video/76979871?h=x", "https://vimeo.com/channels/staffpicks/76979871"]) {
      expect(parseVideoLink(link)).toEqual({ source: "vimeo", ref: "76979871" });
    }
  });

  it("refuses other hosts and malformed ids", () => {
    for (const link of ["https://evil.example/watch?v=dQw4w9WgXcQ", "https://www.youtube.com/watch?v=short", "javascript:alert(1)", "", "https://vimeo.com/about"]) {
      expect(parseVideoLink(link)).toBeNull();
    }
  });

  it("matches the server's video schema", () => {
    expect(v.safeParse(videoSchema, parseVideoLink("https://youtu.be/dQw4w9WgXcQ")).success).toBe(true);
    expect(v.safeParse(videoSchema, { source: "stream", ref: "x" }).success).toBe(false);
  });
});

describe("slugs", () => {
  it("suggests a slug from a title", () => {
    expect(slugFromTitle("Intro to SQL!")).toBe("intro-to-sql");
    expect(slugFromTitle("  Café -- Basics  ")).toBe("cafe-basics");
    expect(v.safeParse(slugSchema, slugFromTitle("Intro to SQL!")).success).toBe(true);
  });

  it("makes the hidden slug from a Latin, Khmer or symbol-only title, always a valid slug (decision 0054)", () => {
    const cases = [
      { title: "Intro to SQL!", fallback: "course", slug: "intro-to-sql" },
      { title: "មេរៀនទី ១", fallback: "lesson", slug: "lesson" },
      { title: "SQL មូលដ្ឋាន", fallback: "course", slug: "sql" },
      { title: "!!! ??? ---", fallback: "course", slug: "course" },
      { title: "x".repeat(200), fallback: "lesson", slug: "x".repeat(80) },
    ] as const;
    for (const { title, fallback, slug } of cases) {
      const hidden = hiddenSlugFromTitle({ title, fallback });
      expect(hidden, title).toBe(slug);
      expect(v.safeParse(slugSchema, hidden).success, title).toBe(true);
    }
  });

  it("refuses badly formed slugs", () => {
    for (const slug of ["Intro", "a b", "-a", "a-", "a--b", ""]) expect(v.safeParse(slugSchema, slug).success).toBe(false);
  });
});

describe("formatDuration", () => {
  it("shows hours, minutes and seconds, leaving out the parts that are 0", () => {
    expect(formatDuration(300)).toBe("5m");
    expect(formatDuration(90)).toBe("1m 30s");
    expect(formatDuration(45)).toBe("45s");
    expect(formatDuration(30_001)).toBe("8h 20m 1s");
    expect(formatDuration(3600)).toBe("1h");
    expect(formatDuration(3605)).toBe("1h 5s");
    expect(formatDuration(86_400)).toBe("24h");
  });
});
