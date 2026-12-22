import { unzipSync } from "fflate";
import { describe, expect, it, vi } from "vitest";
import { checkCoursePackage } from "#server/features/courses/course-import.service";
import { packCourseJson } from "#server/features/courses/course-json.service";
import type { FetchLink } from "#server/features/courses/image-link.service";
import type { CourseFileProblem } from "#shared/documents/course-file";
import { SAMPLE_MANIFEST, sampleFiles } from "./course-files";
import { errorOf, PNG_BYTES } from "./fixtures";

// A course sent as JSON (M26): packed into the course file, with its picture links opened under decision 0061's rules.

const files = sampleFiles();
const lessons = Object.fromEntries(Object.entries(files).filter(([path]) => path.startsWith("lessons/"))) as Record<string, string>;
const images = { "images/cover.png": "https://pics.example/cover.png", "images/table.png": "https://pics.example/table.png" };
const SAMPLE_JSON = { course: SAMPLE_MANIFEST, lessons, images };

const servePng: FetchLink = async () => new Response(new Uint8Array(PNG_BYTES));

function pack(options: { json: unknown; fetchLink?: FetchLink }) {
  const { json, fetchLink = servePng } = options;
  const bytes = json instanceof Uint8Array ? json : new TextEncoder().encode(typeof json === "string" ? json : JSON.stringify(json));
  return packCourseJson({ bytes, fetchLink });
}

async function problemsOf(promise: Promise<unknown>) {
  const error = await errorOf(promise);
  expect(error.code).toBe("COURSE_FILE_INVALID");
  return (error.data as { problems: CourseFileProblem[] }).problems;
}

describe("packCourseJson", () => {
  it("packs the course, its lessons and the pictures of its links into one course file", async () => {
    const zip = unzipSync(await pack({ json: SAMPLE_JSON }));
    expect(Object.keys(zip).sort()).toEqual(Object.keys(files).sort());
    expect(JSON.parse(new TextDecoder().decode(zip["course.json"]))).toEqual(SAMPLE_MANIFEST);
    for (const [path, text] of Object.entries(lessons)) expect(new TextDecoder().decode(zip[path])).toBe(text);
    for (const path of Object.keys(images)) expect([...zip[path]!]).toEqual([...PNG_BYTES]);
  });

  it.each([
    ["not JSON", "{ course"],
    ["not UTF-8", new Uint8Array([0x7B, 0xFF, 0x7D])],
    ["no course", { lessons }],
    ["an unknown field", { ...SAMPLE_JSON, ownerId: "author-2" }],
    ["a lesson that is no text", { ...SAMPLE_JSON, lessons: { "lessons/a.md": 1 } }],
    ["an array", []],
  ])("refuses %s with VALIDATION_FAILED", async (_name, json) => {
    expect(await errorOf(pack({ json }))).toMatchObject({ code: "VALIDATION_FAILED", status: 400 });
  });

  it("refuses paths outside lessons/ and images/, so nothing can stand in for course.json or climb out", async () => {
    const fetchLink = vi.fn(servePng);
    const json = { ...SAMPLE_JSON, lessons: { ...lessons, "course.json": "{}", "images/x.png": "x" }, images: { ...images, "lessons/a.md": "https://pics.example/a" } };
    expect((await problemsOf(pack({ json, fetchLink }))).map((problem) => problem.code)).toEqual(["PACKAGE_INVALID", "PACKAGE_INVALID", "PACKAGE_INVALID"]);
    const climbing = { ...SAMPLE_JSON, lessons: { ...lessons, "lessons/../../x.md": "x" } };
    expect((await problemsOf(pack({ json: climbing, fetchLink }))).map((problem) => problem.code)).toContain("PACKAGE_INVALID");
    expect(fetchLink).not.toHaveBeenCalled();
  });

  it("opens no link of a course with a mistake, and none the course doesn't show", async () => {
    const fetchLink = vi.fn(servePng);
    await problemsOf(pack({ json: { ...SAMPLE_JSON, course: { ...SAMPLE_MANIFEST, title: "" } }, fetchLink }));
    expect(fetchLink).not.toHaveBeenCalled();
    await pack({ json: { ...SAMPLE_JSON, images: { ...images, "images/unused.png": "https://pics.example/unused.png" } }, fetchLink });
    expect(fetchLink.mock.calls.map(([url]) => url).sort()).toEqual(Object.values(images).sort());
  });

  it("opens only the links the course shows when more than 50 are unused", async () => {
    const unused = Object.fromEntries(Array.from({ length: 60 }, (_, index) => [`images/unused-${index}.png`, "https://pics.example/broken"]));
    const fetchLink = vi.fn<FetchLink>(async (url) => (url.endsWith("broken") ? new Response(null, { status: 404 }) : new Response(new Uint8Array(PNG_BYTES))));
    const zip = await pack({ json: { ...SAMPLE_JSON, images: { ...unused, ...images } }, fetchLink });
    expect(fetchLink.mock.calls.map(([url]) => url).sort()).toEqual(Object.values(images).sort());
    expect(await checkCoursePackage({ bytes: zip })).toMatchObject({ ok: true, moreIgnoredFiles: 10 });
  });

  it("refuses a path too long for a zip, and a course nested too deeply to write, with a 400", async () => {
    const long = `${"x".repeat(70_000)}.md`;
    expect((await problemsOf(pack({ json: { ...SAMPLE_JSON, lessons: { ...lessons, [`lessons/${long}`]: "x" } } }))).map((problem) => problem.code)).toEqual(["PACKAGE_INVALID"]);
    expect((await problemsOf(pack({ json: { ...SAMPLE_JSON, images: { ...images, [`images/${long}`]: "https://pics.example/x" } } }))).map((problem) => problem.code)).toEqual(["PACKAGE_INVALID"]);
    const nested = `{"course":{"a":${"[".repeat(100_000)}${"]".repeat(100_000)}}}`;
    expect(await errorOf(pack({ json: nested }))).toMatchObject({ code: "VALIDATION_FAILED", status: 400 });
  });

  it("names each picture whose link is private, broken or no picture", async () => {
    const fetchLink = vi.fn<FetchLink>(async () => new Response("<html>"));
    const json = { ...SAMPLE_JSON, images: { ...images, "images/cover.png": "https://127.0.0.1/cover.png" } };
    const problems = await problemsOf(pack({ json, fetchLink }));
    expect(problems.map(({ code, file }) => [code, file]).sort()).toEqual([["IMAGE_INVALID", "images/cover.png"], ["IMAGE_INVALID", "images/table.png"]]);
    // The private address was never opened.
    expect(fetchLink.mock.calls.map(([url]) => url)).toEqual([images["images/table.png"]]);
  });

  it("stops when the pictures together are over the course file's 10 MB", async () => {
    const big = new Uint8Array(2 * 1024 * 1024);
    big.set(PNG_BYTES);
    const names = Array.from({ length: 12 }, (_, index) => `images/p${index}.png`);
    const body = names.map((name) => `![A picture](../${name})`).join("\n\n");
    const json = {
      course: SAMPLE_MANIFEST,
      lessons: { ...lessons, "lessons/02-where.md": `${lessons["lessons/02-where.md"]}\n${body}\n` },
      images: { ...images, ...Object.fromEntries(names.map((name) => [name, `https://pics.example/${name}`])) },
    };
    const fetchLink = vi.fn<FetchLink>(async () => new Response(big));
    expect((await problemsOf(pack({ json, fetchLink }))).map((problem) => problem.code)).toEqual(["PACKAGE_TOO_LARGE"]);
    expect(fetchLink.mock.calls.length).toBeLessThan(14);
  });
});
