import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { courses, courseUpdates, lessons, questions, sections, updateLessons, updateQuestions, updateSections } from "#server/db/schema/courses";
import { outboxMessages } from "#server/db/schema/outbox";
import { createAuthorTestDb } from "#server/testing/db";
import { createMemoryFileStore } from "#server/testing/files";
import type { Db } from "#server/utils/db";
import { createCategory } from "#server/features/courses/categories.service";
import { importCourse, replaceCourseFromFile } from "#server/features/courses/course-import.service";
import { publishCourseUpdate, reviewCourseUpdate, startCourseUpdate } from "#server/features/courses/course-updates.service";
import { getCourseView } from "#server/features/courses/courses.service";
import { updateSection } from "#server/features/courses/sections.service";
import { SAMPLE_MANIFEST, lessonFile, sampleFiles, sampleZip, zipOf } from "./course-files";
import { authorContext, errorOf } from "./fixtures";

// A course file replacing a course that has left draft (M23, decision 0059): the file goes into the course's private
// update, matched to its rows by title, type and prompt so they keep their ids; the live course is untouched.

let db: Db;

beforeEach(async () => {
  ({ db } = await createAuthorTestDb());
});

type Manifest = typeof SAMPLE_MANIFEST;

/** The sample course, imported and then published (straight in the table: the sample's pool is small). */
async function publishedSample() {
  const context = authorContext(db);
  await createCategory({ ...context, input: { name: "Databases", slug: "databases" } });
  const { courseId, version } = await importCourse({ ...context, files: createMemoryFileStore().store, bytes: sampleZip() });
  await db.update(courses).set({ status: "published", publishedAt: 1 }).where(eq(courses.id, courseId));
  return { courseId, version };
}

function edited(change: (manifest: Manifest) => void) {
  const manifest = structuredClone(SAMPLE_MANIFEST) as Manifest;
  change(manifest);
  return manifest;
}

interface IdsByTitleOptions {
  courseId: string;
  table: typeof lessons | typeof updateLessons;
}

async function idsByTitle(options: IdsByTitleOptions) {
  const { courseId, table } = options;
  const rows = await db.select({ id: table.id, title: table.title }).from(table).where(eq(table.courseId, courseId)).all();
  return new Map(rows.map((row) => [row.title, row.id]));
}

async function liveRows(courseId: string) {
  return {
    course: await db.select().from(courses).where(eq(courses.id, courseId)).get(),
    sections: await db.select().from(sections).where(eq(sections.courseId, courseId)).all(),
    lessons: await db.select().from(lessons).where(eq(lessons.courseId, courseId)).all(),
    questions: await db.select().from(questions).where(eq(questions.courseId, courseId)).all(),
  };
}

/** `expectedUpdateId` is null when left out: no update is open. */
function replace(options: { courseId: string; expectedVersion: number; expectedUpdateId?: string | null; manifest?: unknown; keyId?: string }) {
  const { courseId, expectedVersion, expectedUpdateId = null, manifest = SAMPLE_MANIFEST, keyId } = options;
  return replaceCourseFromFile({ ...authorContext(db), files: createMemoryFileStore().store, bytes: sampleZip(manifest), courseId, expectedVersion, expectedUpdateId, keyId });
}

describe("replacing a published course from a course file", () => {
  it("writes the update with matched rows keeping their ids; a renamed lesson is removed plus added in Review", async () => {
    const { courseId, version: liveVersion } = await publishedSample();
    const before = await liveRows(courseId);
    const liveLessons = await idsByTitle({ courseId, table: lessons });
    const manifest = edited((file) => {
      file.title = "Intro to SQL, revised";
      file.sections[0]!.lessons[1] = { ...file.sections[0]!.lessons[1]!, title: "Your first SELECT" } as never;
      file.sections[0]!.examQuestions!.push({ type: "single", prompt: "Which keyword filters rows?", choices: [{ text: "WHERE", correct: true }, { text: "FROM", correct: false }] });
    });

    const result = await replace({ courseId, expectedVersion: liveVersion, manifest, keyId: "key-1" });
    expect(await liveRows(courseId)).toEqual(before);
    const update = await db.select().from(courseUpdates).where(eq(courseUpdates.courseId, courseId)).get();
    expect(update).toMatchObject({ title: "Intro to SQL, revised", baseVersion: liveVersion, version: result.version });

    // Sections, documents, the quiz and its questions, and the exam questions matched: same ids.
    const updateLessonIds = await idsByTitle({ courseId, table: updateLessons });
    for (const title of ["What is SQL?", "Check yourself"].filter((name) => liveLessons.has(name))) expect(updateLessonIds.get(title)).toBe(liveLessons.get(title));
    expect([...updateLessonIds.values()].filter((id) => [...liveLessons.values()].includes(id))).toHaveLength(liveLessons.size - 1);
    expect((await db.select({ id: updateSections.id }).from(updateSections).all()).map((row) => row.id).sort())
      .toEqual(before.sections.map((row) => row.id).sort());
    const updateQuestionRows = await db.select().from(updateQuestions).where(eq(updateQuestions.courseId, courseId)).all();
    for (const live of before.questions) {
      // Matched and unchanged: the stored fields are kept, so publish won't count them as changed.
      expect(updateQuestionRows.find((row) => row.id === live.id)).toMatchObject({ contentJson: live.contentJson, answerKeyJson: live.answerKeyJson, version: live.version });
    }
    expect(updateLessonIds.has("Your first query")).toBe(false);

    const review = await reviewCourseUpdate({ db, actorId: "author-1", courseId, countLearnersInProgress: async () => 3 });
    // A course file has no ids, so its cover and images are uploaded again under new names: the cover and the
    // document that shows an image count as changed (as a draft replace stores them anew).
    expect(review).toMatchObject({
      courseFields: ["title", "coverKey"],
      sections: { added: [], changed: [], removed: [] },
      lessons: {
        added: [{ title: "Your first SELECT", type: "video" }],
        changed: [{ item: { title: "What is SQL?" }, fields: ["documentBody"] }],
        removed: [{ id: liveLessons.get("Your first query"), title: "Your first query" }],
      },
      questions: { added: [{ prompt: "Which keyword filters rows?", pool: "exam" }], changed: [], removed: [] },
      warnings: [{ code: "LESSONS_ADDED", learnersInProgress: 3 }, { code: "LESSONS_REMOVED", learnersInProgress: 3 }],
    });
    // A key wrote it: no R2 delete (the live course still uses its files), and publishing stays the author's.
    expect(await db.select().from(outboxMessages).all()).toEqual([]);
  });

  it("a second replace sends the update's version and matches the update's rows, so the ids stay; a stale one is 409", async () => {
    const { courseId, version: liveVersion } = await publishedSample();
    const first = await replace({ courseId, expectedVersion: liveVersion });
    const ids = await idsByTitle({ courseId, table: updateLessons });
    const expectedUpdateId = first.updateId;
    expect(await errorOf(replace({ courseId, expectedVersion: liveVersion, expectedUpdateId }))).toMatchObject({ code: "VERSION_CONFLICT", data: { currentVersion: first.version } });
    const second = await replace({ courseId, expectedVersion: first.version, expectedUpdateId });
    expect(await idsByTitle({ courseId, table: updateLessons })).toEqual(ids);
    expect((await getCourseView({ db, actorId: "author-1", id: courseId })).version).toBe(second.version);
  });

  it("the right version with another update's id, or with none, is 409 and changes nothing", async () => {
    const { courseId, version: liveVersion } = await publishedSample();
    const { version, updateId: earlier } = await replace({ courseId, expectedVersion: liveVersion });
    // The earlier update is gone and a later one, edited by the author, has reached the same number.
    await db.delete(courseUpdates).where(eq(courseUpdates.courseId, courseId));
    const started = await startCourseUpdate({ ...authorContext(db), input: { courseId, expectedVersion: liveVersion } });
    await db.update(courseUpdates).set({ version, title: "The author's" }).where(eq(courseUpdates.courseId, courseId));
    const stored = async () => ({
      live: await liveRows(courseId),
      update: await db.select().from(courseUpdates).all(),
      sections: await db.select().from(updateSections).all(),
      lessons: await db.select().from(updateLessons).all(),
      questions: await db.select().from(updateQuestions).all(),
    });
    const before = await stored();
    for (const expectedUpdateId of [earlier, null]) {
      expect(await errorOf(replace({ courseId, expectedVersion: version, expectedUpdateId })), String(expectedUpdateId))
        .toMatchObject({ code: "VERSION_CONFLICT", data: { currentVersion: version } });
      expect(await stored()).toEqual(before);
    }
    expect((await replace({ courseId, expectedVersion: version, expectedUpdateId: started.update!.id })).updateId).toBe(started.update!.id);
  });

  it("an update swapped for a later one with the same number while the pictures are stored: 409, the later one kept", async () => {
    const { courseId, version: liveVersion } = await publishedSample();
    const { version, updateId } = await replace({ courseId, expectedVersion: liveVersion });
    const { store, files } = createMemoryFileStore();
    const put = store.put.bind(store);
    let swapped = false;
    store.put = async (...args) => {
      if (!swapped) {
        swapped = true;
        await db.delete(courseUpdates).where(eq(courseUpdates.courseId, courseId));
        await startCourseUpdate({ ...authorContext(db), input: { courseId, expectedVersion: liveVersion } });
        await db.update(courseUpdates).set({ version, title: "The author's" }).where(eq(courseUpdates.courseId, courseId));
      }
      return put(...args);
    };
    const stale = replaceCourseFromFile({ ...authorContext(db), files: store, bytes: sampleZip(), courseId, expectedVersion: version, expectedUpdateId: updateId });
    expect(await errorOf(stale)).toMatchObject({ code: "VERSION_CONFLICT" });
    expect(swapped).toBe(true);
    expect(await db.select().from(courseUpdates).all()).toMatchObject([{ title: "The author's", version, fileVersion: null }]);
    expect(files.size).toBe(0);
  });

  it("answers the update it wrote, also when another one is open by the time it answers", async () => {
    const { courseId, version: liveVersion } = await publishedSample();
    const batch = db.batch.bind(db);
    let written: string | undefined;
    vi.spyOn(db, "batch").mockImplementationOnce(async (steps) => {
      const result = await batch(steps);
      written = (await db.select().from(courseUpdates).get())!.id;
      await db.delete(courseUpdates).where(eq(courseUpdates.courseId, courseId));
      await startCourseUpdate({ ...authorContext(db), input: { courseId, expectedVersion: liveVersion } });
      return result;
    });
    const answer = await replace({ courseId, expectedVersion: liveVersion });
    expect(answer.updateId).toBe(written);
    expect((await db.select().from(courseUpdates).get())!.id).not.toBe(written);
  });

  it("remembers the file's version on the update; an update a person starts has none, though the course came from a file", async () => {
    const { courseId, version: liveVersion } = await publishedSample();
    const fileVersionOf = async () => (await db.select().from(courseUpdates).where(eq(courseUpdates.courseId, courseId)).get())!.fileVersion;
    expect((await liveRows(courseId)).course!.fileVersion).toBe(liveVersion);
    const started = await startCourseUpdate({ ...authorContext(db), input: { courseId, expectedVersion: liveVersion } });
    expect(await fileVersionOf()).toBeNull();
    const { version } = await replace({ courseId, expectedVersion: started.version, expectedUpdateId: started.update!.id });
    expect(await fileVersionOf()).toBe(version);
    expect((await getCourseView({ db, actorId: "author-1", id: courseId })).version).toBe(version);
  });

  it("the live version never matches an update opened since, however many edits it holds: 409, the edits kept", async () => {
    // A draft's version now counts its rows (decision 0072), and so does an update's: started at 1, the update would
    // pass the live number after a few edits, and a replace sent with that number would delete them.
    const { courseId, version } = await publishedSample();
    const liveVersion = version + 3; // As publishing and two saves of the details leave it.
    await db.update(courses).set({ version: liveVersion }).where(eq(courses.id, courseId));
    const { update } = await startCourseUpdate({ ...authorContext(db), input: { courseId, expectedVersion: liveVersion } });
    const [section] = await db.select().from(updateSections).where(eq(updateSections.courseId, courseId)).all();
    for (let edit = 0; edit < 5; edit += 1) {
      const title = `Edit ${edit}`;
      await updateSection({ ...authorContext(db), input: { id: section!.id, expectedVersion: section!.version + edit, title } });
      expect(await errorOf(replace({ courseId, expectedVersion: liveVersion, expectedUpdateId: update!.id })), title).toMatchObject({ code: "VERSION_CONFLICT" });
      expect((await getCourseView({ db, actorId: "author-1", id: courseId })).sections.map((row) => row.title)).toContain(title);
    }
  });

  it("publishing the replaced update keeps the matched ids live and soft-removes the renamed lesson", async () => {
    const { courseId, version: liveVersion } = await publishedSample();
    const live = await idsByTitle({ courseId, table: lessons });
    const manifest = edited((file) => {
      file.sections[0]!.lessons[1] = { ...file.sections[0]!.lessons[1]!, title: "Your first SELECT" } as never;
      // A pool big enough for publish's readiness check (the file turns the exam on, M19).
      const more = Array.from({ length: 18 }, (_, n) => ({ type: "single", prompt: `Question ${n}?`, choices: [{ text: "Yes", correct: true }, { text: "No", correct: false }] }));
      file.sections[0]!.examQuestions!.push(...(more as never[]));
    });
    const { version } = await replace({ courseId, expectedVersion: liveVersion, manifest });
    await publishCourseUpdate({ ...authorContext(db), input: { courseId, expectedVersion: version } });
    const rows = await db.select().from(lessons).where(eq(lessons.courseId, courseId)).all();
    expect(rows.find((row) => row.id === live.get("Your first query"))).toMatchObject({ removedAt: expect.any(Number) });
    expect(rows.find((row) => row.title === "Your first SELECT")).toMatchObject({ removedAt: null, version: 1 });
    for (const [title, id] of live) if (title !== "Your first query") expect(rows.find((row) => row.id === id)).toMatchObject({ title, removedAt: null });
  });

  it("a file whose category matches none keeps the course's category, and the notes agree with what was saved", async () => {
    const { courseId, version: liveVersion } = await publishedSample();
    const liveCategory = (await db.select().from(courses).where(eq(courses.id, courseId)).get())!.categoryId;
    const manifest = edited((file) => {
      file.category = "no-such-category";
    });

    const result = await replace({ courseId, expectedVersion: liveVersion, manifest });
    const update = await db.select().from(courseUpdates).where(eq(courseUpdates.courseId, courseId)).get();
    expect(update!.categoryId).toBe(liveCategory);
    // The agent still learns the name didn't match, but the kept category means CATEGORY_MISSING is not a problem.
    expect(result.notes.unmatchedCategory).toBe("no-such-category");
    expect(result.notes.publishProblems).not.toContain("CATEGORY_MISSING");
    expect(result.notes.publishProblems).toEqual((await reviewCourseUpdate({ db, actorId: "author-1", courseId, countLearnersInProgress: async () => 0 })).problems);
  });

  it("a matched document lesson keeps its PDF; a renamed or new one has none; publishing keeps the file and queues no delete", async () => {
    const { courseId, version: liveVersion } = await publishedSample();
    const live = await idsByTitle({ courseId, table: lessons });
    const keptKey = `lesson-pdfs/${live.get("What is SQL?")}/old.pdf`;
    await db.update(lessons).set({ pdfKey: keptKey }).where(eq(lessons.id, live.get("What is SQL?")!));
    await db.update(lessons).set({ pdfKey: `lesson-pdfs/${live.get("WHERE")}/where.pdf` }).where(eq(lessons.id, live.get("WHERE")!));
    const manifest = edited((file) => {
      const more = Array.from({ length: 18 }, (_, n) => ({ type: "single", prompt: `Question ${n}?`, choices: [{ text: "Yes", correct: true }, { text: "No", correct: false }] }));
      file.sections[0]!.examQuestions!.push(...(more as never[]));
    });
    // The second document is renamed in the file, so it is a new lesson (its old one is removed) and has no PDF.
    const bytes = zipOf({ ...sampleFiles(manifest), "lessons/02-where.md": lessonFile({ title: "Renamed filter lesson", body: "## Filter rows\n\nUse `WHERE`.\n" }) });
    const { version } = await replaceCourseFromFile({ ...authorContext(db), files: createMemoryFileStore().store, bytes, courseId, expectedVersion: liveVersion, expectedUpdateId: null });

    const inUpdate = await db.select().from(updateLessons).where(eq(updateLessons.courseId, courseId)).all();
    expect(inUpdate.find((row) => row.title === "What is SQL?")).toMatchObject({ id: live.get("What is SQL?"), pdfKey: keptKey });
    expect(inUpdate.filter((row) => row.pdfKey !== null).map((row) => row.title)).toEqual(["What is SQL?"]);

    await publishCourseUpdate({ ...authorContext(db), input: { courseId, expectedVersion: version } });
    expect((await db.select().from(lessons).where(eq(lessons.id, live.get("What is SQL?")!)).get())!.pdfKey).toBe(keptKey);
    const queued = (await db.select().from(outboxMessages).all()).map((row) => row.payloadJson);
    expect(queued.some((payload) => payload.includes(keptKey))).toBe(false);
  });
});
