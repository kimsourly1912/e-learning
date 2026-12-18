import { appError, sharedError } from "#server/utils/errors";

// Course content error codes. The author area shows a clear message for each (app/features/authoring/messages.ts).

/** Someone saved first (another tab). Carries the current version when the row still exists. */
export function versionConflictError(currentVersion?: number) {
  return sharedError("VERSION_CONFLICT", { data: currentVersion === undefined ? {} : { currentVersion } });
}

export function categoryNotFoundError() {
  return appError("CATEGORY_NOT_FOUND", { status: 404, message: "Category not found" });
}

export function courseNotFoundError() {
  return appError("COURSE_NOT_FOUND", { status: 404, message: "Course not found" });
}

export function sectionNotFoundError() {
  return appError("SECTION_NOT_FOUND", { status: 404, message: "Section not found" });
}

export function lessonNotFoundError() {
  return appError("LESSON_NOT_FOUND", { status: 404, message: "Lesson not found" });
}

/** Another category or course already uses this slug. Caught from the unique index. */
export function slugTakenError() {
  return appError("SLUG_TAKEN", { status: 409, message: "That slug is already used" });
}

/** Another category has this name (ignoring case). Caught from the unique index. */
export function categoryNameTakenError() {
  return appError("CATEGORY_NAME_TAKEN", { status: 409, message: "A category with that name exists" });
}

/** A published or unpublished course must keep a category (the table check is the final guard). */
export function categoryRequiredError() {
  return appError("CATEGORY_REQUIRED", { status: 400, message: "A published course needs a category" });
}

/** A course uses the category (the restrict key refused the delete). */
export function categoryInUseError() {
  return appError("CATEGORY_IN_USE", { status: 409, message: "Move its courses to another category first" });
}

/** Only a draft course can be deleted; a published one is unpublished instead. */
export function courseNotDraftError() {
  return sharedError("INVALID_STATE", { message: "Only a draft course can be deleted" });
}

/** Learner history points at the course (restrict keys from progress, tries or certificates). */
export function courseHasLearnersError() {
  return appError("COURSE_HAS_LEARNERS", { status: 409, message: "Learners have used this course; unpublish it instead" });
}

/** A field that doesn't belong to the lesson's type, such as a video on a document lesson. */
export function lessonFieldsDontFitError() {
  return appError("LESSON_FIELDS_DONT_FIT", { status: 400, message: "That field doesn't fit this lesson type" });
}

/** The section list sent for a reorder isn't exactly the live list (another tab added or removed one). */
export function staleOrderError() {
  return sharedError("VERSION_CONFLICT", { message: "The list changed; reload and try again" });
}

/** The file's first bytes don't match an allowed type, whatever its name says. */
export function fileTypeNotAllowedError() {
  return appError("FILE_TYPE_NOT_ALLOWED", { status: 400, message: "This file type is not allowed" });
}

/**
 * A document save with anything not on the allowlist (decision 0046). `data.problems` lists every problem
 * (shared/documents/index.ts DocumentProblem); nothing is removed quietly.
 */
export function documentInvalidError(problems: readonly { code: string; element: string; detail?: string }[]) {
  return appError("DOCUMENT_INVALID", { status: 400, message: "The document has parts that aren't allowed", data: { problems } });
}

/** A lesson's slug is locked once the lesson first became public (decision 0047). */
export function lessonSlugLockedError() {
  return appError("SLUG_LOCKED", { status: 409, message: "The slug can't change after the lesson was first public" });
}

/** Another lesson of the course (removed ones too) has this slug. Caught from the unique index. */
export function lessonSlugTakenError() {
  return appError("SLUG_TAKEN", { status: 409, message: "Another lesson of this course uses that slug" });
}

export function documentTooLargeError() {
  return appError("DOCUMENT_TOO_LARGE", { status: 400, message: "The document is too large" });
}

export function questionNotFoundError() {
  return appError("QUESTION_NOT_FOUND", { status: 404, message: "Question not found" });
}

/** A field that doesn't fit the question's pool, such as an explanation on an exam question. */
export function questionFieldsDontFitError(message = "That field doesn't fit this question") {
  return appError("QUESTION_FIELDS_DONT_FIT", { status: 400, message });
}

/** A lesson quiz question needs a quiz lesson. */
export function lessonNotQuizError() {
  return appError("LESSON_NOT_QUIZ", { status: 400, message: "Questions can only be added to a quiz lesson" });
}

/** A lesson quiz holds at most QUIZ_QUESTIONS_MAX questions, so a learner's submit always fits one request. */
export function quizFullError(max: number) {
  return appError("QUIZ_FULL", { status: 409, message: `A quiz holds at most ${max} questions`, data: { max } });
}

/**
 * The change would leave a published or unpublished course with fewer than 2 x questions per try live exam
 * questions (removing a question or a section, or raising the questions per try).
 */
export function examPoolTooSmallError(details: { size: number; minimum: number }) {
  return appError("EXAM_POOL_TOO_SMALL", {
    status: 409,
    message: `The exam pool needs at least ${details.minimum} questions`,
    data: details,
  });
}

/** Publish refused: the course breaks one or more publish rules (codes in shared/courses.ts PUBLISH_PROBLEMS). */
export function courseNotReadyError(problems: readonly string[]) {
  return appError("COURSE_NOT_READY", { status: 409, message: "The course isn't ready to publish", data: { problems } });
}

/** A wrong status change: publishing a published course, or unpublishing one that isn't published. */
export function invalidCourseStateError(message: string) {
  return sharedError("INVALID_STATE", { message });
}

/** The slug is locked once the course was first published (decision 0020). */
export function slugLockedError() {
  return appError("SLUG_LOCKED", { status: 409, message: "The slug can't change after the course was first published" });
}

/**
 * The saved document adds an image that is no longer stored: an upload nothing saved for 7 days is removed by the
 * daily cleanup (M13, decision 0036). Saving it would leave a broken image, so the author uploads it again. `srcs`
 * are the image addresses as the editor shows them.
 */
export function imageMissingError(srcs: string[]) {
  return appError("IMAGE_MISSING", { status: 409, message: "An image in this document is no longer stored", data: { srcs } });
}
