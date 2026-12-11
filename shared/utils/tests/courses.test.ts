import * as v from "valibot";
import { describe, expect, it } from "vitest";
import { formatDuration, parseVideoLink, slugFromTitle, slugSchema, videoSchema } from "#shared/courses";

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

  it("refuses badly formed slugs", () => {
    for (const slug of ["Intro", "a b", "-a", "a-", "a--b", ""]) expect(v.safeParse(slugSchema, slug).success).toBe(false);
  });
});

describe("formatDuration", () => {
  it("shows minutes and seconds", () => {
    expect(formatDuration(300)).toBe("5 min");
    expect(formatDuration(90)).toBe("1 min 30 s");
  });
});
