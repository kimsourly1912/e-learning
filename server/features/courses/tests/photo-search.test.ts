import { describe, expect, it, vi } from "vitest";
import { plainLine, searchPhotos } from "#server/features/courses/photo-search.service";
import { errorOf, PNG_BYTES } from "./fixtures";

// Photo search (decision 0062): the key goes to Pexels only, and nothing Pexels answers is trusted.

const KEY = "secret-key";
const photo = (id: number, changes: object = {}) => ({
  id,
  url: `https://www.pexels.com/photo/${id}/`,
  photographer: "Ana \"Q\" Lee",
  alt: "Brown [rocks] at\nsunset",
  src: { large2x: `https://images.pexels.com/photos/${id}/a.jpeg?w=940`, tiny: `https://images.pexels.com/photos/${id}/t.jpeg?w=280` },
  ...changes,
});
const answerOf = (photos: object[], more = false) => Response.json({ page: 1, photos, ...(more ? { next_page: "https://api.pexels.com/v1/search?page=2" } : {}) });

function search(options: { answer: () => Response; preview?: (url: string) => Response; apiKey?: string }) {
  const { answer, preview = () => new Response(PNG_BYTES), apiKey = KEY } = options;
  const fetchLink = vi.fn(async (url: string, _init: RequestInit) => (url.startsWith("https://api.pexels.com/") ? answer() : preview(url)));
  return { fetchLink, run: () => searchPhotos({ apiKey, input: { query: "red & blue", page: 1 }, requestId: "r", fetchLink }) };
}

describe("lesson.searchPhotos", () => {
  it("gives photos with their previews inside, in plain text, and the next page", async () => {
    const { run, fetchLink } = search({ answer: () => answerOf([photo(1)], true) });
    const result = await run();
    expect(result.nextPage).toBe(2);
    expect(result.photos).toEqual([{
      id: 1,
      preview: expect.stringMatching(/^data:image\/png;base64,/),
      src: "https://images.pexels.com/photos/1/a.jpeg?w=940",
      pageUrl: "https://www.pexels.com/photo/1/",
      photographer: "Ana Q Lee",
      alt: "Brown rocks at sunset",
    }]);
    expect(fetchLink.mock.calls[0]![0]).toBe("https://api.pexels.com/v1/search?query=red+%26+blue&page=1&per_page=12");
  });

  it("sends the key to the Pexels API only, and never follows a redirect with it", async () => {
    const { run, fetchLink } = search({ answer: () => answerOf([photo(1)]) });
    await run();
    const [api, ...others] = fetchLink.mock.calls;
    expect(api![1]).toMatchObject({ redirect: "manual", headers: { authorization: KEY } });
    expect(others).toHaveLength(1);
    expect(JSON.stringify(others)).not.toContain(KEY);
  });

  it("leaves out a photo whose preview can't be read", async () => {
    const { run } = search({ answer: () => answerOf([photo(1), photo(2)]), preview: (url) => (url.includes("/1/") ? new Response("no", { status: 404 }) : new Response(PNG_BYTES)) });
    expect((await run()).photos.map((found) => found.id)).toEqual([2]);
  });

  it("asks nobody without a key", async () => {
    const { run, fetchLink } = search({ answer: () => answerOf([]), apiKey: "" });
    expect(await errorOf(run())).toMatchObject({ code: "PHOTO_SEARCH_OFF" });
    expect(fetchLink).not.toHaveBeenCalled();
  });

  it.each([
    ["the hourly limit", () => new Response("", { status: 429 }), "PHOTO_SEARCH_BUSY"],
    ["a refused key", () => new Response("", { status: 401 }), "PHOTO_SEARCH_FAILED"],
    ["a redirect", () => new Response(null, { status: 302, headers: { location: "https://evil.example/" } }), "PHOTO_SEARCH_FAILED"],
    ["an answer that isn't JSON", () => new Response("<html>"), "PHOTO_SEARCH_FAILED"],
    ["a picture from another site", () => answerOf([photo(1, { src: { large2x: "https://evil.example/a.png", tiny: "https://evil.example/t.png" } })]), "PHOTO_SEARCH_FAILED"],
    ["a photo page that is a script", () => answerOf([photo(1, { url: "javascript:alert(1)" })]), "PHOTO_SEARCH_FAILED"],
  ])("says so on %s, without the key", async (_name, answer, code) => {
    const error = await errorOf(search({ answer }).run());
    expect(error).toMatchObject({ code, status: 400 });
    expect(JSON.stringify(error)).not.toContain(KEY);
  });
});

describe("plainLine", () => {
  it("keeps names and drops what Markdown reads", () => {
    expect(plainLine({ text: "  José O'Neil *b* `c` <d> \\ \"e\"  ", max: 100 })).toBe("José O'Neil b c d e");
    expect(plainLine({ text: "ab cd", max: 3 })).toBe("ab");
  });
});
