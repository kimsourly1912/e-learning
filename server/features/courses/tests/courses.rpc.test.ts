import { eq } from "drizzle-orm";
import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import type { ContractRouterClient } from "@orpc/contract";
import { beforeEach, describe, expect, it } from "vitest";
import type { contract } from "#shared/contracts";
import { parseLessonFile } from "#shared/documents/lesson-file";
import { POLICIES } from "#server/auth/policies";
import { createRpcHandler } from "#server/orpc/handler";
import { router } from "#server/orpc/router";
import { createAuthorTestDb } from "#server/testing/db";
import { createMemoryFileStore } from "#server/testing/files";
import { testContext } from "#server/testing/rpc";
import type { Db } from "#server/utils/db";
import { categories, courses } from "#server/db/schema/courses";
import { SAMPLE_MANIFEST, sampleZip } from "./course-files";
import { buildPublishableCourse, PDF_BYTES, PNG_BYTES } from "./fixtures";

// The author area through the real router and the app's own oRPC client, files included (multipart).

/** The category list is the admin's (M27). */
const siteAdmin = { kind: "user", userId: "admin-1", emailVerified: true, isAdmin: true, isAuthor: false } as const;
const owner = { kind: "user", userId: "author-1", emailVerified: true, isAdmin: false, isAuthor: true } as const;
let db: Db;

beforeEach(async () => {
  ({ db } = await createAuthorTestDb());
});

interface ClientForOptions {
  files?: { store: globalThis.FileStore; files: Map<string, import("#server/testing/files").MemoryFile>; };
  actor?: Parameters<typeof testContext>[0]["actor"];
}

function clientFor(options: ClientForOptions = {}) {
  const { files = createMemoryFileStore(), actor = owner } = options;
  const handler = createRpcHandler({ router, policies: POLICIES });
  const link = new RPCLink({
    url: "http://localhost/rpc",
    fetch: async (request) => {
      const { response } = await handler.handle(request as Request, { prefix: "/rpc", context: testContext({ db, actor, files: files.store }) });
      return response ?? new Response(null, { status: 404 });
    },
  });
  return { client: createORPCClient<ContractRouterClient<typeof contract>>(link), files };
}

describe("author procedures over RPC", () => {
  it("builds a draft course with two sections, a video lesson and a document lesson with a PDF, and reorders", async () => {
    const { client, files } = clientFor();
    const course = await client.course.create({ title: "Intro to SQL" });
    await client.section.create({ courseId: course.id, title: "Basics" });
    const withSections = await client.section.create({ courseId: course.id, title: "Queries" });
    const [basics, queries] = withSections.sections;

    await client.lesson.create({ type: "video", sectionId: basics!.id, title: "Welcome", durationSeconds: 300, video: { source: "youtube", ref: "dQw4w9WgXcQ" } });
    const document = await client.lesson.create({ type: "document", sectionId: queries!.id, title: "Select", durationSeconds: 600 });
    const withPdf = await client.lesson.uploadPdf({ id: document.id, expectedVersion: 1, file: new File([PDF_BYTES], "notes.pdf", { type: "application/pdf" }) });
    expect(withPdf.pdfUrl).toMatch(/^\/files\/lesson-pdfs\//);
    const { version } = await client.course.get({ id: course.id });
    const withCover = await client.course.uploadCover({ id: course.id, expectedVersion: version, file: new File([PNG_BYTES], "c.png", { type: "image/png" }) });
    expect(files.files.size).toBe(3); // The PDF, the cover and the document's tree under its new version.

    const reordered = await client.section.reorder({ courseId: course.id, expectedVersion: withCover.version, sectionIds: [queries!.id, basics!.id] });
    expect(reordered.sections.map((section) => [section.title, section.lessons.map((lesson) => lesson.title)])).toEqual([
      ["Queries", ["Select"]],
      ["Basics", ["Welcome"]],
    ]);
  });

  it("previews and saves Markdown; a refused save lists every problem the client can read; learners can't preview", async () => {
    const { client } = clientFor();
    const course = await client.course.create({ title: "SQL" });
    const { sections } = await client.section.create({ courseId: course.id, title: "Basics" });
    const lesson = await client.lesson.create({ type: "document", sectionId: sections[0]!.id, title: "Select", durationSeconds: 600 });
    expect(lesson).toMatchObject({ slug: "select", documentBody: "" });

    const markdown = "# Select\n\n::chart\n::\n";
    const preview = await client.lesson.previewDocument({ id: lesson.id, documentBody: markdown });
    expect(preview).toEqual({ tree: { format: 2, nodes: [["h2", { id: "section-select" }, "Select"]] }, problems: [{ code: "ELEMENT_NOT_ALLOWED", element: "chart" }] });
    const input = { id: lesson.id, expectedVersion: 1, title: "Select", durationSeconds: 600 };
    await expect(client.lesson.update({ ...input, documentBody: markdown })).rejects.toMatchObject({
      code: "DOCUMENT_INVALID",
      status: 400,
      data: { problems: [{ code: "ELEMENT_NOT_ALLOWED", element: "chart" }] },
    });
    expect(await client.lesson.update({ ...input, documentBody: "# Select\n" })).toMatchObject({ documentBody: "## Select\n", version: 2 });

    const learner = { kind: "user", userId: "learner-1", emailVerified: true, isAdmin: false, isAuthor: false } as const;
    await expect(clientFor({ files: createMemoryFileStore(), actor: learner }).client.lesson.previewDocument({ id: lesson.id, documentBody: "x" }))
      .rejects.toMatchObject({ status: 403 });
  });

  it("exports a document lesson as a lesson file for the author (M18)", async () => {
    const { client } = clientFor();
    const course = await client.course.create({ title: "Intro to SQL" });
    const section = (await client.section.create({ courseId: course.id, title: "Basics" })).sections[0]!;
    const lesson = await client.lesson.create({ type: "document", sectionId: section.id, title: "Select", durationSeconds: 600 });
    await client.lesson.update({ id: lesson.id, expectedVersion: 1, title: "Select", durationSeconds: 600, documentBody: "## Rows\n" });
    expect(await client.lesson.exportDocument({ id: lesson.id })).toEqual({
      format: "lesson/v1",
      fileName: "select.md",
      text: '---\nformat: lesson/v1\ntitle: "Select"\ndescription: ""\nminutes: 10\nversion: 2\n---\n\n## Rows\n',
      version: 2,
    });
  });

  it("re-imports an edited export, a slug line naming another lesson included: it saves and the slug is ignored (decision 0054)", async () => {
    const { client } = clientFor();
    const course = await client.course.create({ title: "Intro to SQL" });
    const section = (await client.section.create({ courseId: course.id, title: "Basics" })).sections[0]!;
    const other = await client.lesson.create({ type: "document", sectionId: section.id, title: "Joins", durationSeconds: 600 });
    const lesson = await client.lesson.create({ type: "document", sectionId: section.id, title: "Select", durationSeconds: 600 });
    const exported = await client.lesson.exportDocument({ id: lesson.id });
    // An older file with a slug line, edited by hand: a new title, another lesson's slug and more text.
    const edited = exported.text.replace('title: "Select"', `title: "Select rows"\nslug: ${other.slug}`).concat("More text.\n");
    const parsed = await parseLessonFile({ text: edited });
    expect(parsed.problems).toEqual([]);
    expect(parsed.frontMatter).toMatchObject({ title: "Select rows", slug: "joins", version: 1 });

    // What the import window sends: the file's fields and body, never its slug, against the file's version.
    const { title, description, version } = parsed.frontMatter!;
    const saved = await client.lesson.update({ id: lesson.id, expectedVersion: version!, title: title!, durationSeconds: 600, description, documentBody: parsed.body });
    expect(saved).toMatchObject({ title: "Select rows", slug: "select-rows", version: 2 });
    expect((await client.lesson.get({ id: other.id })).slug).toBe("joins");
    // The same file again is stale: 409, as before.
    await expect(client.lesson.update({ id: lesson.id, expectedVersion: version!, title: title!, durationSeconds: 600 })).rejects.toMatchObject({ code: "VERSION_CONFLICT", status: 409 });
  });

  it("an older tab's save gets a 409 the client can read", async () => {
    const { client } = clientFor();
    const course = await client.course.create({ title: "SQL" });
    const input = { id: course.id, expectedVersion: 1, title: "SQL", summary: "", description: "", categoryId: null };
    await client.course.update(input);
    await expect(client.course.update({ ...input, title: "Old tab" })).rejects.toMatchObject({ code: "VERSION_CONFLICT", status: 409 });
  });

  it("refuses a too-large or wrongly typed upload at validation", async () => {
    const { client } = clientFor();
    const course = await client.course.create({ title: "SQL" });
    const big = new File([new Uint8Array(3 * 1024 * 1024)], "big.png", { type: "image/png" });
    await expect(client.course.uploadCover({ id: course.id, expectedVersion: 1, file: big })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    const svg = new File(["<svg/>"], "x.svg", { type: "image/svg+xml" });
    await expect(client.course.uploadCover({ id: course.id, expectedVersion: 1, file: svg })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  });

  it("refuses unknown fields such as accessType", async () => {
    const { client } = clientFor();
    const course = await client.course.create({ title: "SQL" });
    const input = { id: course.id, expectedVersion: 1, title: "SQL", summary: "", description: "", categoryId: null, accessType: "paid" };
    // accessType is not an input: v1 courses are always free.
    await expect(client.course.update(input)).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  });

  it("writes quiz and exam questions and publishes, then unpublishes (M5 done check)", async () => {
    const { client } = clientFor();
    await expect(client.category.create({ name: "Data", slug: "data" })).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });
    // The counts take in other authors' drafts: the admin's list only.
    await expect(client.admin.category.list()).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });
    expect(await client.category.list()).toEqual([]);
    const category = await clientFor({ files: createMemoryFileStore(), actor: siteAdmin }).client.category.create({ name: "Data", slug: "data" });
    const course = await client.course.create({ title: "Intro to SQL" });
    const withSection = await client.section.create({ courseId: course.id, title: "Basics" });
    const section = withSection.sections[0]!;
    const quiz = await client.lesson.create({ type: "quiz", sectionId: section.id, title: "Check", durationSeconds: 120 });
    await client.question.create({
      pool: "lesson",
      lessonId: quiz.id,
      question: { type: "ordering", prompt: "Order the clauses", explanation: "SELECT comes first.", items: ["SELECT", "FROM", "WHERE"] },
    });
    const lessonQuiz = await client.question.listForLesson({ lessonId: quiz.id });
    expect(lessonQuiz.questions[0]?.question).toMatchObject({ type: "ordering", items: ["SELECT", "FROM", "WHERE"] });

    const loaded = await client.course.get({ id: course.id });
    await client.course.update({
      id: course.id, expectedVersion: loaded.version, title: loaded.title, summary: "", description: "", categoryId: category.id, examQuestionsPerTry: 10,
    });
    for (let n = 1; n <= 20; n += 1) {
      await client.question.create({ pool: "exam", sectionId: section.id, question: { type: "true_false", prompt: `Claim ${n}`, explanation: null, correct: n % 2 === 0 } });
    }
    const pool = await client.question.examPool({ courseId: course.id });
    expect(pool).toMatchObject({ size: 20, minimum: 20 });

    // The pool names the course's version as it is after the questions.
    const published = await client.course.publish({ id: course.id, expectedVersion: pool.courseVersion });
    expect(published).toMatchObject({ status: "published", publishProblems: [] });
    const unpublished = await client.course.unpublish({ id: course.id, expectedVersion: published.version });
    expect(unpublished.status).toBe("unpublished");
  });
});

describe("course.import over RPC (M19)", () => {
  const zipFile = (bytes: Uint8Array) => new File([new Uint8Array(bytes)], "intro-sql.zip", { type: "application/zip" });

  it("imports a course file as a new draft and answers its id and notes", async () => {
    const { client, files } = clientFor();
    const result = await client.course.import({ file: zipFile(sampleZip()) });
    expect(result.notes).toEqual({ unmatchedCategory: "databases", publishProblems: ["CATEGORY_MISSING", "EXAM_POOL_TOO_SMALL"], ignoredFiles: [] });
    const course = await client.course.get({ id: result.courseId });
    expect(course).toMatchObject({ status: "draft", title: "Intro to SQL" });
    expect(files.files.size).toBe(2);
  });

  it("refuses a broken file with every problem the client can read", async () => {
    const { client } = clientFor();
    const error = await client.course.import({ file: zipFile(new TextEncoder().encode("not a zip")) }).catch((caught: unknown) => caught);
    expect(error).toMatchObject({ code: "COURSE_FILE_INVALID", status: 400, data: { problems: [{ code: "PACKAGE_INVALID" }] } });
  });

  it("refuses learners and visitors by policy (course.import: author)", async () => {
    const learner = { kind: "user", userId: "learner-1", emailVerified: true, isAdmin: false, isAuthor: false } as const;
    await expect(clientFor({ files: createMemoryFileStore(), actor: learner }).client.course.import({ file: zipFile(sampleZip()) })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(clientFor({ files: createMemoryFileStore(), actor: { kind: "visitor" } }).client.course.import({ file: zipFile(sampleZip()) }))
      .rejects.toMatchObject({ code: "UNAUTHENTICATED" });
    expect(await db.select().from(courses).all()).toHaveLength(0);
  });
});

describe("course.replaceFromFile over RPC (M22)", () => {
  const zipFile = (bytes: Uint8Array) => new File([new Uint8Array(bytes)], "intro-sql.zip", { type: "application/zip" });

  it("replaces a draft: same id, next version, the file's content", async () => {
    const { client } = clientFor();
    const { courseId } = await client.course.import({ file: zipFile(sampleZip()) });
    const { version } = await client.course.get({ id: courseId });
    const result = await client.course.replaceFromFile({ id: courseId, expectedVersion: version, expectedUpdateId: null, file: zipFile(sampleZip({ ...SAMPLE_MANIFEST, title: "Intro to SQL, again" })) });
    expect(result.courseId).toBe(courseId);
    expect(result.version).toBeGreaterThan(version);
    expect(await client.course.get({ id: courseId })).toMatchObject({ title: "Intro to SQL, again", version: result.version, status: "draft" });
  });

  it("a stale version gets 409 VERSION_CONFLICT with the current version, like other app procedures", async () => {
    const { client } = clientFor();
    const { courseId } = await client.course.import({ file: zipFile(sampleZip()) });
    const { version } = await client.course.get({ id: courseId });
    const replaced = await client.course.replaceFromFile({ id: courseId, expectedVersion: version, expectedUpdateId: null, file: zipFile(sampleZip()) });
    await expect(client.course.replaceFromFile({ id: courseId, expectedVersion: version, expectedUpdateId: null, file: zipFile(sampleZip()) }))
      .rejects.toMatchObject({ code: "VERSION_CONFLICT", status: 409, data: { currentVersion: replaced.version } });
  });

  it("a published course gets the file in its update (M23), then the update's version; learners and visitors by policy", async () => {
    const { client } = clientFor();
    const { courseId } = await client.course.import({ file: zipFile(sampleZip()) });
    const { version } = await client.course.get({ id: courseId });
    const [category] = await db.insert(categories).values({ id: crypto.randomUUID(), slug: "db", name: "DB", createdAt: 1, updatedAt: 1 }).returning();
    await db.update(courses).set({ status: "published", categoryId: category!.id, publishedAt: 1 }).where(eq(courses.id, courseId));
    const first = await client.course.replaceFromFile({ id: courseId, expectedVersion: version, expectedUpdateId: null, file: zipFile(sampleZip()) });
    const view = await client.course.get({ id: courseId });
    expect(view).toMatchObject({ liveVersion: version, version: first.version, update: { version: first.version, baseVersion: version } });
    const expectedUpdateId = view.update!.id;
    await expect(client.course.replaceFromFile({ id: courseId, expectedVersion: version, expectedUpdateId, file: zipFile(sampleZip()) }))
      .rejects.toMatchObject({ code: "VERSION_CONFLICT", status: 409, data: { currentVersion: first.version } });
    // The update's version without its id is refused too; with it, the file goes in.
    await expect(client.course.replaceFromFile({ id: courseId, expectedVersion: first.version, expectedUpdateId: null, file: zipFile(sampleZip()) }))
      .rejects.toMatchObject({ code: "VERSION_CONFLICT", status: 409 });
    await client.course.replaceFromFile({ id: courseId, expectedVersion: first.version, expectedUpdateId, file: zipFile(sampleZip()) });

    const learner = { kind: "user", userId: "learner-1", emailVerified: true, isAdmin: false, isAuthor: false } as const;
    await expect(clientFor({ files: createMemoryFileStore(), actor: learner }).client.course.replaceFromFile({ id: courseId, expectedVersion: version, expectedUpdateId: null, file: zipFile(sampleZip()) }))
      .rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(clientFor({ files: createMemoryFileStore(), actor: { kind: "visitor" } }).client.course.replaceFromFile({ id: courseId, expectedVersion: version, expectedUpdateId: null, file: zipFile(sampleZip()) }))
      .rejects.toMatchObject({ code: "UNAUTHENTICATED" });
  });
});

describe("courseUpdate over RPC (M23)", () => {
  it("starts, edits, reviews and publishes an update; the review's version is what publish sends", async () => {
    const { client } = clientFor();
    const built = await buildPublishableCourse({ db, key: "rpc-update" });
    const live = await client.course.publish({ id: built.courseId, expectedVersion: built.version });
    await expect(client.lesson.get({ id: built.videoId }).then((lesson) => client.lesson.update({ id: lesson.id, expectedVersion: lesson.version, title: "x", durationSeconds: 60, video: { source: "youtube", ref: "dQw4w9WgXcQ" } })))
      .rejects.toMatchObject({ code: "UPDATE_NOT_STARTED", status: 409 });

    const started = await client.courseUpdate.start({ courseId: built.courseId, expectedVersion: live.liveVersion });
    expect(await client.courseUpdate.get({ courseId: built.courseId })).toMatchObject({ version: started.version, baseVersion: live.liveVersion });
    await client.course.update({ id: built.courseId, expectedVersion: started.version, title: "Renamed", summary: "", description: "", categoryId: built.categoryId });
    const review = await client.courseUpdate.review({ courseId: built.courseId });
    expect(review).toMatchObject({ courseFields: ["title"], problems: [], warnings: [] });
    const published = await client.courseUpdate.publish({ courseId: built.courseId, expectedVersion: review.version });
    expect(published).toMatchObject({ title: "Renamed", update: null, version: live.liveVersion + 1 });
    await expect(client.courseUpdate.discard({ courseId: built.courseId, expectedVersion: 1 })).rejects.toMatchObject({ code: "UPDATE_NOT_FOUND", status: 404 });
  });
});
