import { requireUserId } from "#server/auth/actor";
import { os } from "#server/orpc/base";
import type { RpcContext } from "#server/orpc/context";
import { deliverOutboxAfterCommit } from "#server/orpc/outbox";
import { getPublicCourse, getPublicLesson, listCatalog } from "./catalog.service";
import { createCategory, deleteCategory, listCategories, reorderCategories, updateCategory } from "./categories.service";
import { countCourseLearners, countCourseLearnersInProgress } from "#server/features/progress";
import { importCourse, replaceCourseFromFile } from "./course-import.service";
import { discardCourseUpdate, getCourseUpdate, publishCourseUpdate, reviewCourseUpdate, startCourseUpdate } from "./course-updates.service";
import {
  archiveCourse,
  courseHasLearners,
  createCourse,
  deleteCourse,
  getCourseView,
  listCourses,
  publishCourse,
  removeCourseCover,
  restoreCourse,
  unpublishCourse,
  updateCourse,
  uploadCourseCover,
} from "./courses.service";
import type { AuthorContext } from "./courses.types";
import { searchPhotos } from "./photo-search.service";
import {
  createLesson,
  exportLessonDocument,
  getLesson,
  moveLesson,
  removeLesson,
  removeLessonPdf,
  reorderLessons,
  updateLesson,
  addLessonImageFromLink,
  uploadLessonImage,
  uploadLessonPdf,
  previewLessonDocument,
} from "./lessons.service";
import { createQuestion, getExamPool, getLessonQuiz, removeQuestion, reorderQuestions, updateQuestion } from "./questions.service";
import { arrangeOutline, createSection, removeSection, reorderSections, updateSection } from "./sections.service";

// Course authoring and questions, plus the public catalog, course page and lesson page (catalog.list,
// course.getPublic and lesson.getPublic, open to anyone; they read published courses only). Every other procedure's policy is the one of the same name (shared/contracts and
// server/auth/policies.ts): an author, or the admin for category writes; the handler applies it before input is validated. oRPC has already read the body by
// then, so the RPC route caps body size and refuses uploads from anyone but the author first
// (server/utils/request-body.ts). The actor id comes from the session.

function authorContext(context: RpcContext): AuthorContext {
  return {
    db: context.db,
    actorId: requireUserId(context.actor),
    requestId: context.requestId,
    now: Date.now(),
    afterCommit: (ids) => deliverOutboxAfterCommit({ context, ids }),
  };
}

/** What an author read needs: the services find only this author's courses (M27). */
function authorRead(context: RpcContext) {
  return { db: context.db, actorId: requireUserId(context.actor) };
}

export const catalogProcedures = {
  list: os.catalog.list.handler(async ({ context, input }) => listCatalog({ db: context.db, input })),
};

export const categoryProcedures = {
  list: os.category.list.handler(async ({ context }) => listCategories({ db: context.db })),
  create: os.category.create.handler(async ({ context, input }) => createCategory({ ...authorContext(context), input })),
  update: os.category.update.handler(async ({ context, input }) => updateCategory({ ...authorContext(context), input })),
  reorder: os.category.reorder.handler(async ({ context, input }) => reorderCategories({ ...authorContext(context), input })),
  delete: os.category.delete.handler(async ({ context, input }) => deleteCategory({ ...authorContext(context), input })),
};

export const courseProcedures = {
  list: os.course.list.handler(async ({ context }) => listCourses(authorRead(context))),
  get: os.course.get.handler(async ({ context, input }) => getCourseView({ ...authorRead(context), id: input.id })),
  create: os.course.create.handler(async ({ context, input }) => createCourse({ ...authorContext(context), input })),
  update: os.course.update.handler(async ({ context, input }) => updateCourse({ ...authorContext(context), input })),
  delete: os.course.delete.handler(async ({ context, input }) => deleteCourse({ ...authorContext(context), input })),
  // Passed in for the same reason as the review's count below.
  hasLearners: os.course.hasLearners.handler(async ({ context, input }) =>
    courseHasLearners({ ...authorRead(context), id: input.id, countLearners: countCourseLearners })),
  archive: os.course.archive.handler(async ({ context, input }) => archiveCourse({ ...authorContext(context), input })),
  restore: os.course.restore.handler(async ({ context, input }) => restoreCourse({ ...authorContext(context), input })),
  uploadCover: os.course.uploadCover.handler(async ({ context, input }) =>
    uploadCourseCover({ ...authorContext(context), files: context.files, input })),
  removeCover: os.course.removeCover.handler(async ({ context, input }) => removeCourseCover({ ...authorContext(context), input })),
  import: os.course.import.handler(async ({ context, input }) =>
    importCourse({ ...authorContext(context), files: context.files, bytes: new Uint8Array(await input.file.arrayBuffer()) })),
  replaceFromFile: os.course.replaceFromFile.handler(async ({ context, input }) =>
    replaceCourseFromFile({
      ...authorContext(context),
      files: context.files,
      courseId: input.id,
      expectedVersion: input.expectedVersion,
      expectedUpdateId: input.expectedUpdateId,
      bytes: new Uint8Array(await input.file.arrayBuffer()),
    })),
  publish: os.course.publish.handler(async ({ context, input }) => publishCourse({ ...authorContext(context), input })),
  unpublish: os.course.unpublish.handler(async ({ context, input }) => unpublishCourse({ ...authorContext(context), input })),
  getPublic: os.course.getPublic.handler(async ({ context, input }) => getPublicCourse({ db: context.db, id: input.id })),
};

export const courseUpdateProcedures = {
  start: os.courseUpdate.start.handler(async ({ context, input }) => startCourseUpdate({ ...authorContext(context), input })),
  get: os.courseUpdate.get.handler(async ({ context, input }) => getCourseUpdate({ ...authorRead(context), courseId: input.courseId })),
  // The learner count comes from the progress feature, passed in: progress imports courses, so courses can't import it.
  review: os.courseUpdate.review.handler(async ({ context, input }) =>
    reviewCourseUpdate({ ...authorRead(context), courseId: input.courseId, countLearnersInProgress: countCourseLearnersInProgress })),
  publish: os.courseUpdate.publish.handler(async ({ context, input }) => publishCourseUpdate({ ...authorContext(context), input })),
  discard: os.courseUpdate.discard.handler(async ({ context, input }) => discardCourseUpdate({ ...authorContext(context), input })),
};

export const sectionProcedures = {
  create: os.section.create.handler(async ({ context, input }) => createSection({ ...authorContext(context), input })),
  update: os.section.update.handler(async ({ context, input }) => updateSection({ ...authorContext(context), input })),
  remove: os.section.remove.handler(async ({ context, input }) => removeSection({ ...authorContext(context), input })),
  reorder: os.section.reorder.handler(async ({ context, input }) => reorderSections({ ...authorContext(context), input })),
  arrange: os.section.arrange.handler(async ({ context, input }) => arrangeOutline({ ...authorContext(context), input })),
};

export const lessonProcedures = {
  get: os.lesson.get.handler(async ({ context, input }) => getLesson({ ...authorRead(context), id: input.id })),
  create: os.lesson.create.handler(async ({ context, input }) => createLesson({ ...authorContext(context), input })),
  update: os.lesson.update.handler(async ({ context, input }) =>
    updateLesson({ ...authorContext(context), files: context.files, input })),
  move: os.lesson.move.handler(async ({ context, input }) => moveLesson({ ...authorContext(context), files: context.files, input })),
  reorder: os.lesson.reorder.handler(async ({ context, input }) => reorderLessons({ ...authorContext(context), input })),
  remove: os.lesson.remove.handler(async ({ context, input }) => removeLesson({ ...authorContext(context), input })),
  uploadPdf: os.lesson.uploadPdf.handler(async ({ context, input }) =>
    uploadLessonPdf({ ...authorContext(context), files: context.files, input })),
  removePdf: os.lesson.removePdf.handler(async ({ context, input }) => removeLessonPdf({ ...authorContext(context), files: context.files, input })),
  previewDocument: os.lesson.previewDocument.handler(async ({ context, input }) => previewLessonDocument({ ...authorRead(context), input })),
  exportDocument: os.lesson.exportDocument.handler(async ({ context, input }) => exportLessonDocument({ ...authorRead(context), id: input.id })),
  uploadImage: os.lesson.uploadImage.handler(async ({ context, input }) =>
    uploadLessonImage({ ...authorContext(context), files: context.files, input })),
  addImageFromLink: os.lesson.addImageFromLink.handler(async ({ context, input }) =>
    addLessonImageFromLink({ ...authorContext(context), files: context.files, input })),
  searchPhotos: os.lesson.searchPhotos.handler(async ({ context, input }) =>
    searchPhotos({ apiKey: context.pexelsApiKey, input, requestId: context.requestId })),
  getPublic: os.lesson.getPublic.handler(async ({ context, input }) =>
    getPublicLesson({ db: context.db, files: context.files, courseId: input.courseId, lessonId: input.lessonId, requestId: context.requestId })),
};

export const questionProcedures = {
  listForLesson: os.question.listForLesson.handler(async ({ context, input }) => getLessonQuiz({ ...authorRead(context), lessonId: input.lessonId })),
  examPool: os.question.examPool.handler(async ({ context, input }) => getExamPool({ ...authorRead(context), courseId: input.courseId })),
  create: os.question.create.handler(async ({ context, input }) => createQuestion({ ...authorContext(context), input })),
  update: os.question.update.handler(async ({ context, input }) => updateQuestion({ ...authorContext(context), input })),
  remove: os.question.remove.handler(async ({ context, input }) => removeQuestion({ ...authorContext(context), input })),
  reorder: os.question.reorder.handler(async ({ context, input }) => reorderQuestions({ ...authorContext(context), input })),
};
