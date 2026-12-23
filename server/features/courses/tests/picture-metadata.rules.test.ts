import { beforeEach, describe, expect, it } from "vitest";
import { courses } from "#server/db/schema/courses";
import { createCategory } from "#server/features/courses/categories.service";
import { checkCoursePackage, importCourse, replaceCourseFromFile } from "#server/features/courses/course-import.service";
import { getCourseView, uploadCourseCover } from "#server/features/courses/courses.service";
import { readPicture } from "#server/features/courses/files.rules";
import { addLessonImageFromLink, uploadLessonImage } from "#server/features/courses/lessons.service";
import { stripPictureMetadata } from "#server/features/courses/picture-metadata.rules";
import { createAuthorTestDb } from "#server/testing/db";
import { createMemoryFileStore } from "#server/testing/files";
import type { MemoryFile } from "#server/testing/files";
import type { Db } from "#server/utils/db";
import { sampleFiles, zipOf } from "./course-files";
import { authorContext, buildCourse, errorOf, fileOf } from "./fixtures";
import {
  ADOBE, concat, DIRTY, dirtyJpeg, dirtyPng, dirtyWebp, HIDDEN, hiddenIn, ICC, JPEG_IMAGE, jpegSegment, PNG_ICC, pngChunk, textOf,
  WEBP_ICC, webpChunk, webpFile, webpHeader, webpImage,
} from "./picture-metadata";
import { pictureBytes } from "./pictures";

// Hidden data is removed from every picture the server stores (decision 0077).

const KINDS = ["jpg", "png", "webp"] as const;
const JFIF = jpegSegment(0xE0, concat("JFIF\0", [1, 1, 0, 0, 1, 0, 1, 0, 0]));
const ICC_SEGMENT = jpegSegment(0xE2, concat("ICC_PROFILE\0", [1, 1], ICC));
const orientationTiff = (orientation: number) => concat("MM", [0, 42, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0, 0, 0, 0, 0]);
const orientationOnly = (orientation: number) => jpegSegment(0xE1, concat("Exif\0\0", orientationTiff(orientation)));

describe("stripPictureMetadata", () => {
  it.each(KINDS)("removes everything hidden from a %s, which reads as the same picture", (kind) => {
    const bytes = DIRTY[kind]();
    const before = bytes.slice();
    expect(hiddenIn(bytes)).not.toEqual([]);
    const stripped = stripPictureMetadata({ bytes, kind })!;
    expect(hiddenIn(stripped)).toEqual([]);
    expect(textOf(stripped)).toContain(ICC);
    expect(readPicture(stripped)).toEqual(readPicture(bytes));
    expect(readPicture(stripped)).toMatchObject({ extension: kind, width: 3, height: 2 });
    expect(stripPictureMetadata({ bytes: stripped, kind })).toEqual(stripped);
    expect(bytes).toEqual(before);
  });

  it("has every hidden text in the JPEG, so the search above proves something", () => {
    expect(hiddenIn(dirtyJpeg())).toEqual(HIDDEN);
  });

  it("keeps a JPEG's orientation alone, its colours and its image bytes", () => {
    const adobe = jpegSegment(0xEE, ADOBE);
    const image = (orientation: Uint8Array | number[]) => concat([0xFF, 0xD8], JFIF, orientation, ICC_SEGMENT, adobe, JPEG_IMAGE);
    for (const littleEndian of [false, true]) {
      expect(stripPictureMetadata({ bytes: dirtyJpeg({ orientation: 6, littleEndian }), kind: "jpg" })).toEqual(image(orientationOnly(6)));
    }
    for (const orientation of [0, 1, 9]) expect(stripPictureMetadata({ bytes: dirtyJpeg({ orientation }), kind: "jpg" })).toEqual(image([]));
  });

  it("drops EXIF it can't read, and keeps the picture", () => {
    for (const exif of [concat("Exif\0\0"), concat("Exif\0\0MM", [0, 42, 0xFF, 0xFF, 0xFF, 0xFF]), concat("Exif\0\0MM", [0, 42, 0, 0, 0, 8, 0xFF, 0xFF, 1, 0x12])]) {
      expect(stripPictureMetadata({ bytes: concat([0xFF, 0xD8], jpegSegment(0xE1, exif), JPEG_IMAGE), kind: "jpg" })).toEqual(concat([0xFF, 0xD8], JPEG_IMAGE));
    }
  });

  it("walks a JPEG with several scans, restart markers and stuffed bytes, and cleans between the scans", () => {
    const scan = concat(jpegSegment(0xDA, new Uint8Array([1, 1, 0, 0, 63, 0])), [0x12, 0xFF, 0x00, 0x34, 0xFF, 0xD0, 0x56]);
    const table = jpegSegment(0xC4, new Uint8Array([0, 1, 2]));
    const file = (between: Uint8Array) => concat([0xFF, 0xD8], scan, between, table, scan, [0xFF, 0xD9]);
    expect(stripPictureMetadata({ bytes: file(jpegSegment(0xFE, concat("COMMENT-HOME"))), kind: "jpg" })).toEqual(file(new Uint8Array()));
  });

  it("keeps a PNG's orientation alone, its profile and its image chunks byte for byte", () => {
    const png = pictureBytes();
    const image = (orientation: Uint8Array | number[]) => concat(png.slice(0, 33), PNG_ICC, orientation, png.slice(33));
    for (const littleEndian of [false, true]) {
      expect(stripPictureMetadata({ bytes: dirtyPng({ orientation: 6, littleEndian }), kind: "png" })).toEqual(image(pngChunk("eXIf", orientationTiff(6))));
    }
    for (const orientation of [0, 1, 9]) expect(stripPictureMetadata({ bytes: dirtyPng({ orientation }), kind: "png" })).toEqual(image([]));
    const kept = ["sRGB", "gAMA", "cHRM", "pHYs", "tRNS", "acTL", "fcTL", "fdAT"].map((type) => pngChunk(type, new Uint8Array([1, 2])));
    const rich = concat(png.slice(0, 33), ...kept, png.slice(33));
    expect(stripPictureMetadata({ bytes: rich, kind: "png" })).toEqual(rich);
  });

  it.each(["webp", "webp-lossless"] as const)("keeps a %s's profile and image, with its flags and size fixed", (type) => {
    expect(stripPictureMetadata({ bytes: dirtyWebp(type), kind: "webp" })).toEqual(webpFile(webpHeader(0x20), WEBP_ICC, webpImage(type)));
  });

  it("keeps a moving WebP's frames", () => {
    const frames = [webpChunk("ANIM", new Uint8Array(6)), webpChunk("ANMF", concat(new Uint8Array(16), webpImage("webp")))];
    const bytes = webpFile(webpHeader(0x0A), ...frames, webpChunk("EXIF", concat("GPS-11.5564N")));
    expect(stripPictureMetadata({ bytes, kind: "webp" })).toEqual(webpFile(webpHeader(0x02), ...frames));
  });

  it.each(["png", "jpg", "webp", "webp-lossless", "webp-transparent"] as const)("leaves a clean %s as it is, and refuses it cut anywhere", (type) => {
    const bytes = pictureBytes({ type });
    const kind = type === "png" || type === "jpg" ? type : "webp";
    expect(stripPictureMetadata({ bytes, kind })).toEqual(bytes);
    for (let length = 0; length < bytes.length; length += 1) expect(stripPictureMetadata({ bytes: bytes.slice(0, length), kind }), `${length} bytes`).toBeNull();
  });

  it("refuses a length that points past the end or back", () => {
    const jpeg = (length: number) => concat([0xFF, 0xD8, 0xFF, 0xFE, length >> 8, length & 0xFF], JPEG_IMAGE);
    for (const length of [0, 1, 0xFFFF]) expect(stripPictureMetadata({ bytes: jpeg(length), kind: "jpg" })).toBeNull();
    const png = pictureBytes();
    new DataView(png.buffer).setUint32(33, 0xFFFFFFFF);
    expect(stripPictureMetadata({ bytes: png, kind: "png" })).toBeNull();
    const webp = pictureBytes({ type: "webp" });
    new DataView(webp.buffer).setUint32(16, 0xFFFFFFFF, true);
    expect(stripPictureMetadata({ bytes: webp, kind: "webp" })).toBeNull();
  });
});

describe("a stored picture", () => {
  let db: Db;
  beforeEach(async () => {
    ({ db } = await createAuthorTestDb());
  });

  function expectClean(options: { files: Map<string, MemoryFile>; count: number }) {
    const { files, count } = options;
    expect(files.size).toBe(count);
    for (const [key, file] of files) {
      expect(hiddenIn(file.body), key).toEqual([]);
      expect(textOf(file.body), key).toContain(ICC);
    }
  }

  // GUARD (decision 0077): withStoredFile stores stripped bytes.
  it.each(KINDS)("has no hidden data as a cover, a lesson picture and a picture from a link (%s)", async (kind) => {
    const context = authorContext(db);
    const { store, files } = createMemoryFileStore();
    const { courseId, documentId: id } = await buildCourse({ db });
    const file = () => fileOf({ bytes: DIRTY[kind](), name: "photo", type: "image/jpeg" });
    const { version } = await getCourseView({ db, actorId: "author-1", id: courseId });
    await uploadCourseCover({ ...context, files: store, input: { id: courseId, expectedVersion: version, file: file() } });
    await uploadLessonImage({ ...context, files: store, input: { id, file: file() } });
    const fetchLink = async () => new Response(new Uint8Array(DIRTY[kind]()));
    await addLessonImageFromLink({ ...context, files: store, input: { id, url: "https://example.com/a" }, fetchLink });
    expectClean({ files, count: 3 });
  });

  // GUARD (decision 0077): putUploads stores stripped bytes, for its three callers.
  it("has no hidden data from a course file: an import, a draft's replace and an update's", async () => {
    const context = authorContext(db);
    await createCategory({ ...context, input: { name: "Databases", slug: "databases" } });
    const bytes = zipOf({ ...sampleFiles(), "images/cover.png": dirtyPng(), "images/table.png": dirtyJpeg() });
    const imported = createMemoryFileStore();
    const { courseId, version } = await importCourse({ ...context, files: imported.store, bytes });
    expectClean({ files: imported.files, count: 2 });

    const replaced = createMemoryFileStore();
    const draft = await replaceCourseFromFile({ ...context, files: replaced.store, bytes, courseId, expectedVersion: version, expectedUpdateId: null });
    expectClean({ files: replaced.files, count: 2 });

    // Its exam pool is too small to publish with an exam; the replace only needs a course that has left draft.
    await db.update(courses).set({ status: "published", publishedAt: 1 });
    const updated = createMemoryFileStore();
    await replaceCourseFromFile({ ...context, files: updated.store, bytes, courseId, expectedVersion: draft.version, expectedUpdateId: null });
    expectClean({ files: updated.files, count: 2 });
  });

  it("is never a cut file: refused with the usual error of each way in, and nothing is stored", async () => {
    const context = authorContext(db);
    const { store, files } = createMemoryFileStore();
    const { courseId, documentId: id } = await buildCourse({ db });
    const cut = pictureBytes({ type: "jpg" }).slice(0, -2);
    const file = () => fileOf({ bytes: cut, name: "a.jpg", type: "image/jpeg" });
    const { version } = await getCourseView({ db, actorId: "author-1", id: courseId });
    expect(await errorOf(uploadCourseCover({ ...context, files: store, input: { id: courseId, expectedVersion: version, file: file() } }))).toMatchObject({ code: "FILE_TYPE_NOT_ALLOWED", status: 400 });
    expect(await errorOf(uploadLessonImage({ ...context, files: store, input: { id, file: file() } }))).toMatchObject({ code: "FILE_TYPE_NOT_ALLOWED" });
    const fetchLink = async () => new Response(new Uint8Array(cut));
    expect(await errorOf(addLessonImageFromLink({ ...context, files: store, input: { id, url: "https://example.com/a.jpg" }, fetchLink }))).toMatchObject({ code: "IMAGE_LINK_NOT_IMAGE" });

    const bytes = zipOf({ ...sampleFiles(), "images/table.png": cut });
    const problems = [{ code: "IMAGE_INVALID", file: "images/table.png" }];
    expect(await checkCoursePackage({ bytes })).toMatchObject({ ok: false, problems });
    expect((await errorOf(importCourse({ ...context, files: store, bytes }))).data?.problems).toMatchObject(problems);
    expect(files.size).toBe(0);
  });
});
