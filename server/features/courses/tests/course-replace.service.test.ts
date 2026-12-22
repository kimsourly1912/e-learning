import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { auditEvents } from "#server/db/schema/audit";
import { user } from "#server/db/schema/auth";
import { categories, courses, courseUpdates, lessons, questions, sections } from "#server/db/schema/courses";
import { outboxMessages } from "#server/db/schema/outbox";
import { courseProgress, lessonProgress } from "#server/db/schema/progress";
import { createAuthorTestDb } from "#server/testing/db";
import { createMemoryFileStore } from "#server/testing/files";
import type { Db } from "#server/utils/db";
import { createCategory } from "#server/features/courses/categories.service";
import { importCourse, replaceCourseFromFile } from "#server/features/courses/course-import.service";
import { updateLesson } from "#server/features/courses/lessons.service";
import { getQuestion, updateQuestion } from "#server/features/courses/questions.service";
import { updateSection } from "#server/features/courses/sections.service";
import { getCourseView } from "#server/features/courses/courses.service";
import { documentTreeKey } from "#server/features/courses/document.rules";
import { lessonFile, SAMPLE_MANIFEST, sampleZip, zipOf } from "./course-files";
import { authorContext, errorOf, NOW, PNG_BYTES } from "./fixtures";

// Replace a draft from a course file (M22, decision 0058): same id, new version, the old content gone with its files
// queued for deletion, all in one guarded batch; never a published or unpublished course, never from a stale version.

let db: Db;

beforeEach(async () => {
  ({ db } = await createAuthorTestDb());
});

/** A second version of the course: new title, one section, a quiz and a lesson with an image, no exam questions. */
const NEW_MANIFEST = {
  format: "course/v1",
  title: "SQL, second edition",
  cover: "images/new-cover.png",
  sections: [
    {
      title: "All of it",
      lessons: [
        { type: "document", file: "lessons/only.md" },
        { type: "quiz", title: "Quick check", minutes: 3, questions: [{ type: "true_false", prompt: "SQL reads tables.", correct: true }] },
      ],
    },
  ],
};

function newZip() {
  return zipOf({
    "course.json": JSON.stringify(NEW_MANIFEST),
    "lessons/only.md": lessonFile({ title: "Everything", minutes: 4, body: "## Tables\n\n![Rows](../images/rows.png)\n" }),
    "images/new-cover.png": PNG_BYTES,
    "images/rows.png": PNG_BYTES,
  });
}

/** An imported draft, at the version the import answered, with a cover and a lesson image in the store. */
async function importedDraft() {
  const memory = createMemoryFileStore();
  const { courseId, version } = await importCourse({ ...authorContext(db), files: memory.store, bytes: sampleZip() });
  const before = await db.select().from(courses).where(eq(courses.id, courseId)).get();
  const oldLessonIds = (await db.select({ id: lessons.id }).from(lessons).where(eq(lessons.courseId, courseId)).all()).map((row) => row.id);
  const documents = await db.select({ id: lessons.id, version: lessons.version }).from(lessons).where(eq(lessons.type, "document")).all();
  const oldTreeKeys = documents.map((lesson) => documentTreeKey({ lessonId: lesson.id, version: lesson.version }));
  return { courseId, version, memory, oldCover: before!.coverKey!, oldLessonIds, oldKeys: [...memory.files.keys()], oldTreeKeys };
}

function replace(options: { courseId: string; expectedVersion: number; bytes?: Uint8Array; files?: ReturnType<typeof createMemoryFileStore>; database?: Db; keyId?: string }) {
  const { courseId, expectedVersion, bytes = newZip(), files = createMemoryFileStore(), database = db, keyId } = options;
  const context = authorContext(database);
  const result = replaceCourseFromFile({ ...context, files: files.store, bytes, courseId, expectedVersion, expectedUpdateId: null, keyId });
  return { result, context };
}

async function r2DeleteKeys() {
  const rows = await db.select().from(outboxMessages).where(eq(outboxMessages.kind, "r2_delete")).all();
  return rows.map((row) => (JSON.parse(row.payloadJson) as { key: string }).key).sort();
}

async function contentOf(courseId: string) {
  return {
    course: await db.select().from(courses).where(eq(courses.id, courseId)).get(),
    sections: await db.select().from(sections).where(eq(sections.courseId, courseId)).all(),
    lessons: await db.select().from(lessons).where(eq(lessons.courseId, courseId)).all(),
    questions: await db.select().from(questions).where(eq(questions.courseId, courseId)).all(),
  };
}

describe("replaceCourseFromFile", () => {
  it("keeps the id, moves the version on and puts the file's content in place of the old", async () => {
    const draft = await importedDraft();
    const { result, context } = replace({ courseId: draft.courseId, expectedVersion: draft.version, files: draft.memory });
    const saved = await result;
    expect(saved).toEqual({
      courseId: draft.courseId,
      version: expect.any(Number),
      updateId: null,
      notes: { unmatchedCategory: null, publishProblems: ["CATEGORY_MISSING"], ignoredFiles: [] },
    });

    expect(saved.version).toBeGreaterThan(draft.version);

    const after = await contentOf(draft.courseId);
    expect(after.course).toMatchObject({
      id: draft.courseId,
      title: "SQL, second edition",
      slug: "sql-second-edition",
      summary: "",
      description: "",
      status: "draft",
      categoryId: null,
      // The new file has no exam questions, so the exam is off (the M19 rule).
      examEnabled: false,
      examQuestionsPerTry: 20,
      version: saved.version,
      fileVersion: saved.version,
    });
    expect(after.course!.coverKey).toMatch(new RegExp(`^covers/${draft.courseId}/`));
    expect(after.course!.coverKey).not.toBe(draft.oldCover);
    const view = await getCourseView({ db, actorId: "author-1", id: draft.courseId });
    expect(view.sections.map((section) => [section.title, section.lessons.map((lesson) => lesson.title)])).toEqual([["All of it", ["Everything", "Quick check"]]]);
    expect(after.lessons.map((lesson) => lesson.id).some((id) => draft.oldLessonIds.includes(id))).toBe(false);
    expect(after.questions).toHaveLength(1);

    // The old cover, the old lesson image and the old document lessons' render trees are queued for deletion, as
    // deleteCourse does, and delivered after the commit.
    const oldTrees = draft.oldLessonIds.flatMap((id) => [...draft.oldTreeKeys].filter((key) => key.startsWith(`lesson-documents/${id}/`)));
    expect(oldTrees).toHaveLength(2);
    expect(await r2DeleteKeys()).toEqual([...draft.oldKeys, ...oldTrees].sort());
    expect(context.afterCommit).toHaveBeenCalledTimes(1);
    expect(context.afterCommit.mock.calls[0]![0]).toHaveLength(4);
    // The new files are stored beside them until the outbox deletes the old ones.
    expect(draft.memory.files.has(after.course!.coverKey!)).toBe(true);
  });

  it("writes a course.replace audit row saying the app or the key sent it, never the key", async () => {
    const draft = await importedDraft();
    const first = await replace({ courseId: draft.courseId, expectedVersion: draft.version }).result;
    await replace({ courseId: draft.courseId, expectedVersion: first.version, keyId: "key-123" }).result;
    const rows = await db.select().from(auditEvents).where(eq(auditEvents.action, "course.replace")).all();
    expect(rows.map((row) => [row.targetId, row.actorId, JSON.parse(row.metadataJson)])).toEqual([
      [draft.courseId, "author-1", { via: "app", sections: 1, lessons: 2, questions: 1, images: 2, bytes: newZip().byteLength, ignoredFiles: 0 }],
      [draft.courseId, "author-1", { via: "api_key", keyId: "key-123", sections: 1, lessons: 2, questions: 1, images: 2, bytes: newZip().byteLength, ignoredFiles: 0 }],
    ]);
  });

  it("refuses a stale version with 409 VERSION_CONFLICT and the current version; nothing changes", async () => {
    const draft = await importedDraft();
    const { version } = await replace({ courseId: draft.courseId, expectedVersion: draft.version }).result;
    const before = await contentOf(draft.courseId);
    const files = createMemoryFileStore();
    expect(await errorOf(replace({ courseId: draft.courseId, expectedVersion: draft.version, files }).result)).toMatchObject({
      code: "VERSION_CONFLICT",
      data: { currentVersion: version },
    });
    expect(await contentOf(draft.courseId)).toEqual(before);
    expect(files.files.size).toBe(0);
  });

  it("answers the version the file was saved at, not one a save right after it made, for an import and a replace", async () => {
    // Another tab renames a section between the batch and the read of the version.
    const database = new Proxy(db, {
      get: (target, key) => (key === "batch"
        ? async (statements: Parameters<Db["batch"]>[0]) => {
          const result = await target.batch(statements);
          await target.update(sections).set({ title: "Edited by hand" });
          return result;
        }
        : Reflect.get(target, key)),
    });
    const imported = await importCourse({ ...authorContext(database), files: createMemoryFileStore().store, bytes: sampleZip() });
    const { courseId } = imported;
    const edited = (await contentOf(courseId)).course!;
    expect(edited.fileVersion).toBe(imported.version);
    expect(edited.version).toBeGreaterThan(imported.version);
    // So the next replace is refused instead of deleting the edit.
    expect(await errorOf(replace({ courseId, expectedVersion: imported.version }).result)).toMatchObject({ code: "VERSION_CONFLICT" });

    const replaced = await replace({ courseId, expectedVersion: edited.version, database }).result;
    const after = (await contentOf(courseId)).course!;
    expect(after.fileVersion).toBe(replaced.version);
    expect(after.version).toBeGreaterThan(replaced.version);
  });

  // The author's edits on the site after the import (decision 0072). Without the triggers of migration 0022 the course
  // version stays, the replace is accepted and the edit is deleted.
  describe("an edit made on the site since the import: 409 VERSION_CONFLICT, the edit kept", () => {
    /** Imports a draft, makes the edit, then sends a file with the version the import answered. */
    async function replaceAfter(edit: (courseId: string) => Promise<unknown>) {
      const { store } = createMemoryFileStore();
      const { courseId, version } = await importCourse({ ...authorContext(db), files: store, bytes: sampleZip() });
      await edit(courseId);
      const edited = await contentOf(courseId);
      const error = await errorOf(replace({ courseId, expectedVersion: version }).result);
      expect(error).toMatchObject({ code: "VERSION_CONFLICT", status: 409, data: { currentVersion: edited.course!.version } });
      expect(await contentOf(courseId)).toEqual(edited);
      return edited;
    }

    it("a lesson", async () => {
      const after = await replaceAfter(async (courseId) => {
        const lesson = (await contentOf(courseId)).lessons.find((row) => row.type === "document")!;
        const { id, version, durationSeconds } = lesson;
        await updateLesson({ ...authorContext(db), files: createMemoryFileStore().store, input: { id, expectedVersion: version, title: "Edited by hand", durationSeconds } });
      });
      expect(after.lessons.map((row) => row.title)).toContain("Edited by hand");
    });

    it("a question", async () => {
      const after = await replaceAfter(async (courseId) => {
        const { id, version } = (await contentOf(courseId)).questions.find((row) => row.type === "single")!;
        const { question } = await getQuestion({ db, actorId: "author-1", id });
        await updateQuestion({ ...authorContext(db), input: { id, expectedVersion: version, question: { ...question, prompt: "Edited by hand?" } } });
      });
      expect(after.questions.map((row) => row.prompt)).toContain("Edited by hand?");
    });

    it("a section title", async () => {
      const after = await replaceAfter(async (courseId) => {
        const { id, version } = (await contentOf(courseId)).sections[0]!;
        await updateSection({ ...authorContext(db), input: { id, expectedVersion: version, title: "Edited by hand" } });
      });
      expect(after.sections.map((row) => row.title)).toContain("Edited by hand");
    });
  });

  it("a published or unpublished course gets the file in its update, the live content untouched; a missing one 404", async () => {
    const draft = await importedDraft();
    const [category] = await db.insert(categories).values({ id: crypto.randomUUID(), slug: "db", name: "DB", createdAt: NOW, updatedAt: NOW }).returning();
    for (const status of ["published", "unpublished"] as const) {
      await db.delete(courseUpdates).where(eq(courseUpdates.courseId, draft.courseId));
      await db.update(courses).set({ status, categoryId: category!.id, publishedAt: NOW }).where(eq(courses.id, draft.courseId));
      const before = await contentOf(draft.courseId);
      const result = await replace({ courseId: draft.courseId, expectedVersion: draft.version }).result;
      const update = await db.select().from(courseUpdates).where(eq(courseUpdates.courseId, draft.courseId)).get();
      expect([result.version, update?.title], status).toEqual([update!.version, NEW_MANIFEST.title]);
      expect(await contentOf(draft.courseId)).toEqual(before);
      expect(await r2DeleteKeys()).toEqual([]);
    }
    expect(await errorOf(replace({ courseId: crypto.randomUUID(), expectedVersion: 1 }).result)).toMatchObject({ code: "COURSE_NOT_FOUND" });
  });

  it("a bad file is refused whole (400 COURSE_FILE_INVALID) and changes nothing", async () => {
    const draft = await importedDraft();
    const before = await contentOf(draft.courseId);
    const error = await errorOf(replace({ courseId: draft.courseId, expectedVersion: draft.version, bytes: sampleZip({ ...SAMPLE_MANIFEST, title: "" }) }).result);
    expect(error.code).toBe("COURSE_FILE_INVALID");
    expect(await contentOf(draft.courseId)).toEqual(before);
  });

  describe("races between the read and the batch (the batch guard)", () => {
    function racing(change: (target: Db) => Promise<unknown>) {
      return new Proxy(db, {
        get: (target, key) => (key === "batch"
          ? async (statements: Parameters<Db["batch"]>[0]) => {
            await change(target);
            return target.batch(statements);
          }
          : Reflect.get(target, key)),
      });
    }

    it("another save moved the version: 409 VERSION_CONFLICT, the new uploads deleted, the old content kept", async () => {
      const draft = await importedDraft();
      const files = createMemoryFileStore();
      const database = racing((target) => target.update(courses).set({ version: 500 }).where(eq(courses.id, draft.courseId)));
      expect(await errorOf(replace({ courseId: draft.courseId, expectedVersion: draft.version, files, database }).result)).toMatchObject({
        code: "VERSION_CONFLICT",
        data: { currentVersion: 500 },
      });
      expect(files.files.size).toBe(0);
      const after = await contentOf(draft.courseId);
      expect(after.lessons.map((lesson) => lesson.id).sort()).toEqual([...draft.oldLessonIds].sort());
      expect(await r2DeleteKeys()).toEqual([]);
    });

    it("it was published meanwhile: 409 COURSE_NOT_DRAFT", async () => {
      const draft = await importedDraft();
      const category = await createCategory({ ...authorContext(db), input: { name: "Databases", slug: "databases" } });
      const database = racing((target) => target.update(courses).set({ status: "published", categoryId: category.id, publishedAt: NOW }).where(eq(courses.id, draft.courseId)));
      expect(await errorOf(replace({ courseId: draft.courseId, expectedVersion: draft.version, database }).result)).toMatchObject({ code: "COURSE_NOT_DRAFT" });
    });

    it("learner rows on an old lesson (restrict keys): 409 COURSE_HAS_LEARNERS, nothing changed", async () => {
      const draft = await importedDraft();
      const files = createMemoryFileStore();
      const database = racing(async (target) => {
        await target.insert(user).values({ id: "learner-1", name: "l", email: "l@example.com", createdAt: new Date(NOW), updatedAt: new Date(NOW) });
        await target.insert(courseProgress).values({ userId: "learner-1", courseId: draft.courseId, startedAt: NOW, lastActivityAt: NOW });
        await target.insert(lessonProgress).values({ userId: "learner-1", courseId: draft.courseId, lessonId: draft.oldLessonIds[0]!, createdAt: NOW, updatedAt: NOW });
      });
      expect(await errorOf(replace({ courseId: draft.courseId, expectedVersion: draft.version, files, database }).result)).toMatchObject({ code: "COURSE_HAS_LEARNERS", status: 409 });
      expect(files.files.size).toBe(0);
      expect((await contentOf(draft.courseId)).course?.version).toBe(draft.version);
    });

    it("a failed batch deletes the new uploads and keeps the old draft", async () => {
      const draft = await importedDraft();
      const files = createMemoryFileStore();
      const failing = new Proxy(db, { get: (target, key) => (key === "batch" ? () => Promise.reject(new Error("D1 down")) : Reflect.get(target, key)) });
      await expect(replace({ courseId: draft.courseId, expectedVersion: draft.version, files, database: failing }).result).rejects.toThrow("D1 down");
      expect(files.files.size).toBe(0);
      expect((await contentOf(draft.courseId)).course).toMatchObject({ version: draft.version, title: "Intro to SQL" });
    });
  });
});
