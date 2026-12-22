import { beforeEach, describe, expect, it } from "vitest";
import { createAuthorTestDb } from "#server/testing/db";
import { createMemoryFileStore } from "#server/testing/files";
import type { Db } from "#server/utils/db";
import { loadDocumentTree } from "#server/features/courses/document.service";
import { previewLessonDocument, updateLesson } from "#server/features/courses/lessons.service";
import { authorContext, buildCourse, errorOf } from "./fixtures";

let db: Db;

beforeEach(async () => {
  ({ db } = await createAuthorTestDb());
});

const LESSON = "0190a3b2-1c2d-7e3f-8a4b-5c6d7e8f9a0b";

describe("loadDocumentTree", () => {
  it("rebuilds a missing tree from the Markdown and stores it, then reads the stored one", async () => {
    const { store, files } = createMemoryFileStore();
    const tree = await loadDocumentTree({ files: store, lessonId: LESSON, version: 4, markdown: "# Hi\n" });
    expect(tree).toEqual({ format: 2, nodes: [["h2", { id: "section-hi" }, "Hi"]] });
    const key = `lesson-documents/${LESSON}/4.f2.json`;
    expect(files.has(key)).toBe(true);

    // The stored copy wins over the Markdown (proves the read path skips the parser).
    files.set(key, { body: new TextEncoder().encode(JSON.stringify({ format: 2, nodes: ["stored"] })), contentType: "application/json", uploadedAt: 0 });
    expect(await loadDocumentTree({ files: store, lessonId: LESSON, version: 4, markdown: "# Hi\n" })).toEqual({ format: 2, nodes: ["stored"] });
  });

  it("rebuilds a stored tree of another format or one that isn't JSON", async () => {
    const { store, files } = createMemoryFileStore();
    const key = `lesson-documents/${LESSON}/1.f2.json`;
    files.set(key, { body: new TextEncoder().encode(JSON.stringify({ format: 1, nodes: ["old"] })), contentType: "application/json", uploadedAt: 0 });
    expect((await loadDocumentTree({ files: store, lessonId: LESSON, version: 1, markdown: "Text" })).nodes).toEqual([["p", {}, "Text"]]);
    files.set(key, { body: new TextEncoder().encode("{broken"), contentType: "application/json", uploadedAt: 0 });
    expect((await loadDocumentTree({ files: store, lessonId: LESSON, version: 1, markdown: "Text" })).nodes).toEqual([["p", {}, "Text"]]);
  });

  it("leaves out parts a stricter allowlist refuses in old Markdown, never shows them", async () => {
    const { store } = createMemoryFileStore();
    const tree = await loadDocumentTree({ files: store, lessonId: LESSON, version: 1, markdown: "Kept\n\n::chart\nsecret\n::\n" });
    expect(tree.nodes).toEqual([["p", {}, "Kept"]]);
  });

  it("still answers when R2 fails, rebuilding from the Markdown", async () => {
    const { store } = createMemoryFileStore();
    const failing = { ...store, get: async () => { throw new Error("R2 down"); }, put: async () => { throw new Error("R2 down"); } };
    expect((await loadDocumentTree({ files: failing, lessonId: LESSON, version: 1, markdown: "Text" })).nodes).toEqual([["p", {}, "Text"]]);
  });
});

describe("previewLessonDocument", () => {
  it("returns the tree and every problem, and stores nothing", async () => {
    const { documentId } = await buildCourse({ db });
    const preview = await previewLessonDocument({ db, actorId: "author-1", input: { id: documentId, documentBody: "## Hi\n\n::chart\n::\n\n```python\nx\n```\n" } });
    expect(preview.tree.nodes[0]).toEqual(["h2", { id: "section-hi" }, "Hi"]);
    expect(preview.problems.map((problem) => problem.code).sort()).toEqual(["CODE_LANGUAGE_NOT_ALLOWED", "ELEMENT_NOT_ALLOWED"]);
    // The lesson didn't change.
    const saved = await updateLesson({ ...authorContext(db), files: createMemoryFileStore().store, input: { id: documentId, expectedVersion: 1, title: "Reading", durationSeconds: 60 } });
    expect(saved.documentBody).toBe("");
  });

  it("refuses a lesson that isn't a document, and a body over the limit", async () => {
    const { documentId, videoId } = await buildCourse({ db });
    expect(await errorOf(previewLessonDocument({ db, actorId: "author-1", input: { id: videoId, documentBody: "x" } }))).toMatchObject({ code: "LESSON_FIELDS_DONT_FIT" });
    expect(await errorOf(previewLessonDocument({ db, actorId: "author-1", input: { id: documentId, documentBody: "a".repeat(100_001) } }))).toMatchObject({ code: "DOCUMENT_TOO_LARGE" });
  });
});
