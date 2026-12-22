import { beforeEach, describe, expect, it } from "vitest";
import { auditEvents } from "#server/db/schema/audit";
import { courses } from "#server/db/schema/courses";
import { createCategory } from "#server/features/courses/categories.service";
import { checkCoursePackage, importCourse, replaceCourseFromFile } from "#server/features/courses/course-import.service";
import { packCourseJson } from "#server/features/courses/course-json.service";
import { startCourseUpdate } from "#server/features/courses/course-updates.service";
import { getCourseView, publishCourse, uploadCourseCover } from "#server/features/courses/courses.service";
import { isOwnLessonImage, markdownImageKeys } from "#server/features/courses/document.rules";
import { fileKey, parseFileKey, parseFileName, readPicture } from "#server/features/courses/files.rules";
import { findStoredFile } from "#server/features/courses/files.service";
import { addLessonImageFromLink, getLesson, updateLesson, uploadLessonImage } from "#server/features/courses/lessons.service";
import { createAuthorTestDb } from "#server/testing/db";
import { createMemoryFileStore } from "#server/testing/files";
import type { Db } from "#server/utils/db";
import { pictureSizeOf } from "#shared/pictures";
import { SAMPLE_MANIFEST, sampleFiles, sampleZip, zipOf } from "./course-files";
import { authorContext, buildCourse, buildPublishableCourse, errorOf, fileOf } from "./fixtures";
import { pictureBytes, TOO_MANY_PIXELS } from "./pictures";

// A picture's width and height (decision 0076): read from its header at every way in, limited, and carried by its name.

describe("readPicture", () => {
  it.each([
    ["png", "png"],
    ["jpg", "jpg"],
    ["webp", "webp"],
    ["webp-lossless", "webp"],
    ["webp-transparent", "webp"],
  ] as const)("reads the size of a %s", (type, extension) => {
    expect(readPicture(pictureBytes({ type }))).toMatchObject({ extension, width: 3, height: 2 });
    expect(readPicture(pictureBytes({ type, width: 1600, height: 900 }))).toMatchObject({ extension, width: 1600, height: 900 });
    expect(readPicture(pictureBytes({ type, width: 12_001, height: 1 }))).toBe("too_many_pixels");
  });

  it("allows 12,000 pixels on a side and 50 million in all, and no more", () => {
    const read = (width: number, height: number) => readPicture(pictureBytes({ width, height }));
    expect(read(12_000, 1)).toMatchObject({ width: 12_000 });
    expect(read(1, 12_000)).toMatchObject({ height: 12_000 });
    expect(read(10_000, 5000)).toMatchObject({ width: 10_000, height: 5000 });
    expect(read(12_001, 1)).toBe("too_many_pixels");
    expect(read(1, 12_001)).toBe("too_many_pixels");
    expect(read(10_000, 5001)).toBe("too_many_pixels");
  });

  it("refuses a header that is cut off or gives no size, and types the package knows but the site doesn't allow", () => {
    for (const type of ["png", "webp", "webp-lossless", "webp-transparent"] as const) expect(readPicture(pictureBytes({ type }).slice(0, 18)), type).toBeNull();
    expect(readPicture(pictureBytes({ type: "jpg" }).slice(0, 100))).toBeNull();
    expect(readPicture(pictureBytes({ width: 0 }))).toBeNull();
    expect(readPicture(pictureBytes({ type: "jpg", height: 0 }))).toBeNull();
    expect(readPicture(pictureBytes({ type: "gif" }))).toBeNull();
  });

  // Chromium draws such a file at the size in the second header: RST0 and FF 00 have no length, but the package skips one.
  it.each([["RST0", 0xD0], ["a stuffed zero", 0x00]])("finds the large JPEG header behind %s, which the package skips", (_name, marker) => {
    const large = pictureBytes({ type: "jpg", width: 20_000, height: 20_000 }).slice(2);
    const small = pictureBytes({ type: "jpg" }).slice(2);
    const crafted = new Uint8Array([0xFF, 0xD8, 0xFF, marker, 0, 0, ...large, ...small]);
    new DataView(crafted.buffer).setUint16(4, 2 + large.length);
    expect(readPicture(crafted)).toBe("too_many_pixels");
  });
});

describe("a picture with too many pixels", () => {
  let db: Db;
  beforeEach(async () => {
    ({ db } = await createAuthorTestDb());
  });

  const file = () => fileOf({ bytes: TOO_MANY_PIXELS, name: "a.png", type: "image/png" });
  const uploads = async () => (await db.select().from(auditEvents).all()).filter((row) => /cover|image/.test(row.action));
  const badFiles = () => ({ ...sampleFiles(), "images/table.png": TOO_MANY_PIXELS });
  const IMAGE_PROBLEM = [{ code: "IMAGE_INVALID", file: "images/table.png", message: expect.stringContaining("too many pixels") }];

  it("is refused as a cover, in a draft and in an open update", async () => {
    const context = authorContext(db);
    const { store, files } = createMemoryFileStore();
    const course = await buildPublishableCourse({ db });
    const upload = (expectedVersion: number) => errorOf(uploadCourseCover({ ...context, files: store, input: { id: course.courseId, expectedVersion, file: file() } }));
    expect(await upload(course.version)).toMatchObject({ code: "IMAGE_TOO_MANY_PIXELS", status: 400 });

    const live = await publishCourse({ ...context, input: { id: course.courseId, expectedVersion: course.version } });
    await startCourseUpdate({ ...context, input: { courseId: course.courseId, expectedVersion: live.version } });
    const update = await getCourseView({ db, actorId: "author-1", id: course.courseId });
    expect(await upload(update.version)).toMatchObject({ code: "IMAGE_TOO_MANY_PIXELS", status: 400 });
    expect(files.size).toBe(0);
    expect(await uploads()).toEqual([]);
  });

  it("is refused in a lesson, from a file and from a link (Pexels' pictures come as links)", async () => {
    const context = authorContext(db);
    const { store, files } = createMemoryFileStore();
    const { documentId: id } = await buildCourse({ db });
    expect(await errorOf(uploadLessonImage({ ...context, files: store, input: { id, file: file() } }))).toMatchObject({ code: "IMAGE_TOO_MANY_PIXELS", status: 400 });
    for (const url of ["https://example.com/a.png", "https://images.pexels.com/photos/1/a.jpeg?w=940"]) {
      const fetchLink = async () => new Response(new Uint8Array(TOO_MANY_PIXELS));
      expect(await errorOf(addLessonImageFromLink({ ...context, files: store, input: { id, url }, fetchLink }))).toMatchObject({ code: "IMAGE_TOO_MANY_PIXELS", status: 400 });
    }
    expect(files.size).toBe(0);
    expect(await uploads()).toEqual([]);
  });

  it("is a problem of a course file: the public check, an import and both replaces", async () => {
    const context = authorContext(db);
    const bytes = zipOf(badFiles());
    expect(await checkCoursePackage({ bytes })).toMatchObject({ ok: false, problems: IMAGE_PROBLEM });
    expect(await checkCoursePackage({ bytes: zipOf({ ...sampleFiles(), "images/cover.png": TOO_MANY_PIXELS }) })).toMatchObject({ ok: false, problems: [{ code: "IMAGE_INVALID", file: "images/cover.png" }] });

    const { store, files } = createMemoryFileStore();
    expect((await errorOf(importCourse({ ...context, files: store, bytes }))).data?.problems).toMatchObject(IMAGE_PROBLEM);
    expect(await db.select().from(courses).all()).toEqual([]);
    expect(files.size).toBe(0);

    // The sample's category, which a published course must have.
    await createCategory({ ...context, input: { name: "Databases", slug: "databases" } });
    const { courseId, version } = await importCourse({ ...context, files: store, bytes: sampleZip() });
    const before = [...files.keys()];
    const replace = () => errorOf(replaceCourseFromFile({ ...context, files: store, bytes, courseId, expectedVersion: version, expectedUpdateId: null }));
    expect((await replace()).data?.problems).toMatchObject(IMAGE_PROBLEM);
    await db.update(courses).set({ status: "published", publishedAt: 1 });
    expect((await replace()).data?.problems).toMatchObject(IMAGE_PROBLEM);
    expect([...files.keys()]).toEqual(before);
  });

  it("is a problem of a course sent as JSON", async () => {
    const lessons = Object.fromEntries(Object.entries(sampleFiles()).filter(([path]) => path.startsWith("lessons/")));
    const images = { "images/cover.png": "https://pics.example/cover.png", "images/table.png": "https://pics.example/table.png" };
    const bytes = new TextEncoder().encode(JSON.stringify({ course: SAMPLE_MANIFEST, lessons, images }));
    const fetchLink = async (url: string) => new Response(new Uint8Array(url.endsWith("table.png") ? TOO_MANY_PIXELS : pictureBytes()));
    expect((await errorOf(packCourseJson({ bytes, fetchLink }))).data?.problems).toMatchObject(IMAGE_PROBLEM);
  });
});

describe("a stored picture's name", () => {
  const LESSON = "0190a000-0000-7000-8000-000000000001";
  const OTHER = "0190a000-0000-7000-8000-000000000002";
  const FILE = "0190a000-0000-7000-8000-0000000000aa";
  const NAMES = [`${FILE}-1600x900.webp`, `${FILE}.webp`];
  const WRONG_NAMES = ["-1600", "-1600x", "-x900", "-0x900", "-1600x0", "-01600x900", "-1600x900x2", "-1600X900", "-100000x1", "1600x900", "-1600x-900", "-1600x900-"].map((size) => `${FILE}${size}.webp`);
  const key = (name: string) => `lesson-images/${LESSON}/${name}`;

  it("holds the width and height; a PDF's name has none", () => {
    const kind = readPicture(pictureBytes({ type: "webp", width: 1600, height: 900 }));
    if (kind === null || typeof kind === "string") throw new Error("not a picture");
    expect(fileKey({ folder: "lessonImage", ownerId: LESSON, fileId: FILE, kind })).toBe(key(NAMES[0]!));
    expect(parseFileName(`${FILE}-1600x900.pdf`)).toBeNull();
  });

  it("gives the page its size, and null for an old name or a wrong one", () => {
    expect(pictureSizeOf(`/files/${key(NAMES[0]!)}`)).toEqual({ width: 1600, height: 900 });
    for (const name of [NAMES[1]!, ...WRONG_NAMES]) expect(pictureSizeOf(`/files/${key(name)}`), name).toBeNull();
  });

  it.each(NAMES)("%s is served, swept, and matched in a body, under its own lesson only", (name) => {
    expect(parseFileName(name)?.kind.contentType).toBe("image/webp");
    expect(parseFileKey(key(name))).toEqual({ folder: "lessonImage", ownerId: LESSON });
    expect(markdownImageKeys({ lessonId: LESSON, markdown: `![a](/files/${key(name)}){width="60"}` })).toEqual([key(name)]);
    expect(markdownImageKeys({ lessonId: OTHER, markdown: `![a](/files/${key(name)})` })).toEqual([]);
    expect(isOwnLessonImage({ src: `/files/${key(name)}`, lessonId: LESSON })).toBe(true);
    expect(isOwnLessonImage({ src: `/files/${key(name)}`, lessonId: OTHER })).toBe(false);
  });

  it.each(WRONG_NAMES)("%s is no stored picture", (name) => {
    expect(parseFileName(name)).toBeNull();
    expect(parseFileKey(key(name))).toBeNull();
    expect(markdownImageKeys({ lessonId: LESSON, markdown: `![a](/files/${key(name)})` })).toEqual([]);
    expect(isOwnLessonImage({ src: `/files/${key(name)}`, lessonId: LESSON })).toBe(false);
  });

  it("an old and a new name are saved, copied into an update and served", async () => {
    const { db } = await createAuthorTestDb();
    const context = authorContext(db);
    const { store } = createMemoryFileStore();
    const course = await buildPublishableCourse({ db });
    const id = course.documentId;
    const { src } = await uploadLessonImage({ ...context, files: store, input: { id, file: fileOf({ bytes: pictureBytes({ width: 1600, height: 900 }), name: "a.png", type: "image/png" }) } });
    expect(src).toMatch(/-1600x900\.png$/);
    const oldKey = `lesson-images/${id}/${FILE}.png`;
    await store.put(oldKey, pictureBytes(), "image/png");
    const documentBody = `![New](${src})\n\n![Old](/files/${oldKey})\n`;
    const saved = await updateLesson({ ...context, files: store, input: { id, expectedVersion: 1, title: "Reading", durationSeconds: 600, documentBody } });
    expect(saved.documentBody).toBe(documentBody);

    const { version } = await getCourseView({ db, actorId: "author-1", id: course.courseId });
    const live = await publishCourse({ ...context, input: { id: course.courseId, expectedVersion: version } });
    await startCourseUpdate({ ...context, input: { courseId: course.courseId, expectedVersion: live.version } });
    expect((await getLesson({ db, actorId: "author-1", id })).documentBody).toBe(documentBody);
    for (const fileName of [src.split("/").at(-1)!, `${FILE}.png`]) {
      expect(await findStoredFile({ db, folder: "lesson-images", ownerId: id, fileName })).toMatchObject({ isPublic: true });
      expect(await findStoredFile({ db, folder: "lesson-images", ownerId: course.videoId, fileName })).toBeNull();
    }
  });
});
