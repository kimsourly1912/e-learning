import { beforeEach, describe, expect, it, vi } from "vitest";
import { addLessonImageFromLink } from "#server/features/courses/lessons.service";
import { createAuthorTestDb } from "#server/testing/db";
import { createMemoryFileStore } from "#server/testing/files";
import type { Db } from "#server/utils/db";
import { LESSON_IMAGE_MAX_BYTES } from "#shared/courses";
import { publicImageUrl } from "#server/features/courses/image-link.rules";
import { authorContext, buildCourse, errorOf, PNG_BYTES } from "./fixtures";

// A picture from a link (decision 0061): only public https addresses are opened, at every hop, and the answer is
// trusted for nothing but its bytes.

describe("which links the server opens", () => {
  it.each(["https://example.com/a.png", "https://images.example.co.uk/a?b=c", "https://example.com:443/a.png"])("opens %s", (link) => {
    expect(publicImageUrl({ link })).not.toBeNull();
  });

  it.each([
    "http://example.com/a.png",
    "ftp://example.com/a.png",
    "data:image/png;base64,AAAA",
    "https://example.com:8443/a.png",
    "https://user:pass@example.com/a.png",
    "https://localhost/a.png",
    "https://app.localhost/a.png",
    "https://printer.local/a.png",
    "https://metadata.google.internal/a.png",
    "https://metadata.google.internal./a.png",
    "https://intranet/a.png",
    "https://127.0.0.1/a.png",
    "https://169.254.169.254/latest",
    "https://2130706433/a.png",
    "https://0x7f.1/a.png",
    "https://[::1]/a.png",
    "not a link",
  ])("never opens %s", (link) => {
    expect(publicImageUrl({ link })).toBeNull();
  });
});

describe("lesson.addImageFromLink", () => {
  let db: Db;
  beforeEach(async () => {
    ({ db } = await createAuthorTestDb());
  });

  interface AddOptions {
    answers: (Response | Error)[];
    url?: string;
  }

  async function add(options: AddOptions) {
    const { answers, url = "https://example.com/a.png" } = options;
    const { documentId, videoId } = await buildCourse({ db });
    const memory = createMemoryFileStore();
    const fetchLink = vi.fn(async () => {
      const answer = answers.shift();
      if (!answer || answer instanceof Error) throw answer ?? new Error("no more answers");
      return answer;
    });
    const run = (id = documentId) => addLessonImageFromLink({ ...authorContext(db), files: memory.store, input: { id, url }, fetchLink });
    return { documentId, videoId, fetchLink, run };
  }
  const redirect = (location: string) => new Response(null, { status: 302, headers: { location } });

  it("stores the picture as this lesson's own, whatever type the site claims", async () => {
    const { documentId, fetchLink, run } = await add({
      answers: [redirect("/b.png"), new Response(PNG_BYTES, { headers: { "content-type": "text/html" } })],
    });
    expect((await run()).src).toMatch(new RegExp(`^/files/lesson-images/${documentId}/[0-9a-f-]{36}-3x2\\.png$`));
    expect(fetchLink).toHaveBeenLastCalledWith("https://example.com/b.png", expect.objectContaining({ redirect: "manual" }));
  });

  it("checks a redirect like the link itself", async () => {
    const { fetchLink, run } = await add({
      answers: [redirect("https://169.254.169.254/latest"), new Response(PNG_BYTES)],
    });
    expect(await errorOf(run())).toMatchObject({ code: "IMAGE_LINK_NOT_ALLOWED", status: 400 });
    expect(fetchLink).toHaveBeenCalledTimes(1);
  });

  it("stops after three redirects", async () => {
    const { fetchLink, run } = await add({ answers: Array.from({ length: 9 }, () => redirect("/again")) });
    expect(await errorOf(run())).toMatchObject({ code: "IMAGE_LINK_UNREACHABLE" });
    expect(fetchLink).toHaveBeenCalledTimes(4);
  });

  it.each([
    ["a page", () => new Response("<html></html>", { headers: { "content-type": "image/png" } }), "IMAGE_LINK_NOT_IMAGE"],
    ["an SVG", () => new Response("<svg xmlns='http://www.w3.org/2000/svg'/>"), "IMAGE_LINK_NOT_IMAGE"],
    ["a picture over the limit", () => new Response(new Uint8Array(LESSON_IMAGE_MAX_BYTES + 1)), "IMAGE_LINK_TOO_LARGE"],
    ["a missing page", () => new Response("no", { status: 404 }), "IMAGE_LINK_UNREACHABLE"],
    ["no answer", () => new Error("timeout"), "IMAGE_LINK_UNREACHABLE"],
  ])("refuses %s", async (_name, answer, code) => {
    const { run } = await add({ answers: [answer()] });
    expect(await errorOf(run())).toMatchObject({ code, status: 400 });
  });

  it("opens nothing for a lesson that isn't a document", async () => {
    const { videoId, fetchLink, run } = await add({ answers: [new Response(PNG_BYTES)] });
    expect(await errorOf(run(videoId))).toMatchObject({ code: "LESSON_FIELDS_DONT_FIT" });
    expect(fetchLink).not.toHaveBeenCalled();
  });
});
