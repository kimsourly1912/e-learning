import { beforeEach, describe, expect, it } from "vitest";
import { findStoredFile } from "#server/features/courses";
import { getLesson, updateLesson, uploadLessonImage, uploadLessonPdf } from "#server/features/courses/lessons.service";
import { PDF_BYTES, PNG_BYTES, authorContext, changeLiveCourse, fileOf } from "#server/features/courses/tests/fixtures";
import { mayReadCourseFiles } from "#server/features/progress";
import { openLesson } from "#server/features/progress/progress.service";
import { createAuthorTestDb } from "#server/testing/db";
import { createMemoryFileStore } from "#server/testing/files";
import type { Db } from "#server/utils/db";
import { AUTHOR, buildLearnerCourse, newLearner, T0, unpublish, VISITOR } from "./fixtures";
import type { BuiltCourse } from "./fixtures";

// Who may read a lesson file through /files (server/routes/files/...): the route asks findStoredFile which course a
// file belongs to, and mayReadCourseFiles whether the caller may open that course.

let db: Db;
let course: BuiltCourse;
const { store } = createMemoryFileStore();

beforeEach(async () => {
  ({ db } = await createAuthorTestDb());
  course = await buildLearnerCourse(db, { key: "files-course" });
});

function partsOf(src: string) {
  const [, , folder = "", ownerId = "", fileName = ""] = src.split("/");
  return { folder, ownerId, fileName };
}

/** An image uploaded to the published document lesson through an update (M23); `saved` publishes it in the document. */
async function imageInDocument(options: { saved: boolean }) {
  const context = authorContext(db);
  let src = "";
  await changeLiveCourse(db, course.courseId, async () => {
    ({ src } = await uploadLessonImage({ ...context, files: store, input: { id: course.documentId, file: fileOf(PNG_BYTES, "a.png", "image/png") } }));
    if (options.saved) {
      const lesson = await getLesson({ db, actorId: "author-1", id: course.documentId });
      await updateLesson({
        ...context,
        files: store,
        input: { id: course.documentId, expectedVersion: lesson.version, title: "Reading", durationSeconds: 600, documentBody: `![A diagram](${src})` },
      });
    }
  });
  return src;
}

describe("lesson files for learners", () => {
  it("makes an image the saved document of a published course shows public (M16), visitors included", async () => {
    const src = await imageInDocument({ saved: true });
    const stored = await findStoredFile({ db, ...partsOf(src) });
    expect(stored).toMatchObject({ isPublic: true, learnerCourse: { id: course.courseId, status: "published" } });

    const learner = await newLearner(db, "reader");
    expect(await mayReadCourseFiles({ db, actor: learner, course: stored!.learnerCourse! })).toBe(true);
    expect(await mayReadCourseFiles({ db, actor: AUTHOR, course: stored!.learnerCourse! })).toBe(true);
  });

  it("keeps an image the saved text doesn't show, and every PDF, for the author only", async () => {
    const src = await imageInDocument({ saved: false });
    expect(await findStoredFile({ db, ...partsOf(src) })).toMatchObject({ learnerCourse: null });

    await changeLiveCourse(db, course.courseId, async () => {
      const lesson = await getLesson({ db, actorId: "author-1", id: course.documentId });
      await uploadLessonPdf({ ...authorContext(db), files: store, input: { id: course.documentId, expectedVersion: lesson.version, file: fileOf(PDF_BYTES, "a.pdf", "application/pdf") } });
    });
    const pdfKey = (await getLesson({ db, actorId: "author-1", id: course.documentId })).pdfUrl;
    expect(pdfKey).toBeTruthy();
    expect(await findStoredFile({ db, ...partsOf(pdfKey!) })).toMatchObject({ isPublic: false, learnerCourse: null });
  });

  it("opens an unpublished course's images only to learners who started it", async () => {
    const src = await imageInDocument({ saved: true });
    const starter = await newLearner(db, "starter");
    const stranger = await newLearner(db, "stranger");
    await openLesson({ files: createMemoryFileStore().store, db, actor: starter, courseId: course.courseId, lessonId: course.documentId, now: T0 });
    await unpublish(db, course.courseId);

    const stored = await findStoredFile({ db, ...partsOf(src) });
    expect(stored).toMatchObject({ isPublic: false, learnerCourse: { id: course.courseId, status: "unpublished" } });
    expect(await mayReadCourseFiles({ db, actor: VISITOR, course: stored!.learnerCourse! })).toBe(false);
    expect(await mayReadCourseFiles({ db, actor: starter, course: stored!.learnerCourse! })).toBe(true);
    expect(await mayReadCourseFiles({ db, actor: stranger, course: stored!.learnerCourse! })).toBe(false);
  });

  it("never opens a draft's images to learners", async () => {
    const draft = await buildLearnerCourse(db, { key: "draft-files", publish: false });
    const learner = await newLearner(db, "reader");
    expect(await mayReadCourseFiles({ db, actor: learner, course: { id: draft.courseId, status: "draft" } })).toBe(false);
  });
});
