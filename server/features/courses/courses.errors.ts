import { appError, sharedError } from "#server/utils/errors";
import type { CourseFileProblem } from "#shared/documents/course-file";

// Course content error codes. The author area shows a clear message for each (app/features/authoring/utils/messages.ts).

/** Someone saved first (another tab). Carries the current version when the row still exists. */
export function versionConflictError(currentVersion?: number) {
  return sharedError({ code: "VERSION_CONFLICT", data: currentVersion === undefined ? {} : { currentVersion } });
}

export function categoryNotFoundError() {
  return appError({ code: "CATEGORY_NOT_FOUND", status: 404, message: "Category not found" });
}

export function courseNotFoundError() {
  return appError({ code: "COURSE_NOT_FOUND", status: 404, message: "Course not found" });
}

export function sectionNotFoundError() {
  return appError({ code: "SECTION_NOT_FOUND", status: 404, message: "Section not found" });
}

export function lessonNotFoundError() {
  return appError({ code: "LESSON_NOT_FOUND", status: 404, message: "Lesson not found" });
}

/** Another category already uses this slug. Caught from the unique index (course and lesson slugs aren't unique, 0054). */
export function slugTakenError() {
  return appError({ code: "SLUG_TAKEN", status: 409, message: "That slug is already used" });
}

/** Another category has this name (ignoring case). Caught from the unique index. */
export function categoryNameTakenError() {
  return appError({ code: "CATEGORY_NAME_TAKEN", status: 409, message: "A category with that name exists" });
}

/** A published or unpublished course must keep a category (the table check is the final guard). */
export function categoryRequiredError() {
  return appError({ code: "CATEGORY_REQUIRED", status: 400, message: "A published course needs a category" });
}

/** A course uses the category (the restrict key refused the delete). */
export function categoryInUseError() {
  return appError({ code: "CATEGORY_IN_USE", status: 409, message: "Move its courses to another category first" });
}

/** The admin took the course down (M28): its author can edit it but not publish or delete it until it is restored. */
export function courseTakenDownError() {
  return appError({ code: "COURSE_TAKEN_DOWN", status: 409, message: "This course was taken down, so it can't be published or deleted" });
}

/** Only a draft or an archived course can be deleted (decision 0086). */
export function courseNotDeletableError() {
  return sharedError({ code: "INVALID_STATE", message: "Only a draft or an archived course can be deleted" });
}

/** An archived course is read-only until its owner restores it (decision 0086). */
export function courseArchivedError() {
  return appError({ code: "COURSE_ARCHIVED", status: 409, message: "This course is archived. Restore it first" });
}

/** Only a draft can be replaced from a course file (M22): a published or unpublished course never is. */
export function courseNotDraftForReplaceError() {
  return appError({
    code: "COURSE_NOT_DRAFT",
    status: 409,
    message: "Only a draft course can be replaced from a course file",
  });
}

/** Learner history points at the course (restrict keys from progress, tries or certificates). */
export function courseHasLearnersError() {
  return appError({
    code: "COURSE_HAS_LEARNERS",
    status: 409,
    message: "Learners have used this course. You can keep it archived.",
  });
}

/** A field that doesn't belong to the lesson's type, such as a video on a document lesson. */
export function lessonFieldsDontFitError() {
  return appError({ code: "LESSON_FIELDS_DONT_FIT", status: 400, message: "That field doesn't fit this lesson type" });
}

/** The section list sent for a reorder isn't exactly the live list (another tab added or removed one). */
export function staleOrderError() {
  return sharedError({ code: "VERSION_CONFLICT", message: "The list changed; reload and try again" });
}

/** The file's first bytes don't match an allowed type, whatever its name says, or its picture header can't be read. */
export function fileTypeNotAllowedError() {
  return appError({ code: "FILE_TYPE_NOT_ALLOWED", status: 400, message: "This file type is not allowed" });
}

/** The picture's header gives more pixels than a phone can draw (decision 0076), whatever its file size. */
export function imageTooManyPixelsError() {
  return appError({ code: "IMAGE_TOO_MANY_PIXELS", status: 400, message: "This picture has too many pixels" });
}

/** The server won't open this address: not https, or not a public site (decision 0061). */
export function imageLinkNotAllowedError() {
  return appError({ code: "IMAGE_LINK_NOT_ALLOWED", status: 400, message: "This link can't be used" });
}

/** The other site gave no picture: it is down, slow, refuses, or redirects too often. Says no more than that. */
export function imageLinkUnreachableError() {
  return appError({ code: "IMAGE_LINK_UNREACHABLE", status: 400, message: "The picture could not be read from this link" });
}

export function imageLinkTooLargeError() {
  return appError({ code: "IMAGE_LINK_TOO_LARGE", status: 400, message: "The picture at this link is too large" });
}

/** The link opens something else: a page, a GIF, an SVG. */
export function imageLinkNotImageError() {
  return appError({
    code: "IMAGE_LINK_NOT_IMAGE",
    status: 400,
    message: "This link doesn't open a PNG, JPEG or WebP image",
  });
}

/** The owner hasn't given the server a Pexels key (decision 0062). */
export function photoSearchOffError() {
  return appError({ code: "PHOTO_SEARCH_OFF", status: 400, message: "Photo search isn't set up" });
}

/** Pexels' own limit for the site's key is used up. */
export function photoSearchBusyError() {
  return appError({ code: "PHOTO_SEARCH_BUSY", status: 400, message: "Photo search has reached its limit" });
}

export function photoSearchFailedError() {
  return appError({ code: "PHOTO_SEARCH_FAILED", status: 400, message: "Photo search didn't work" });
}

/**
 * A document save with anything not on the allowlist (decision 0046). `data.problems` lists every problem
 * (shared/documents/index.ts DocumentProblem); nothing is removed quietly.
 */
export function documentInvalidError(problems: readonly { code: string; element: string; detail?: string }[]) {
  return appError({
    code: "DOCUMENT_INVALID",
    status: 400,
    message: "The document has parts that aren't allowed",
    data: { problems },
  });
}

/**
 * A course file has problems (M19): nothing was saved. `data.problems` lists the first 50, each with its file, place
 * and plain message; `data.moreProblems` counts the rest.
 */
export function courseFileInvalidError(data: { problems: readonly CourseFileProblem[]; moreProblems?: number }) {
  return appError({
    code: "COURSE_FILE_INVALID",
    status: 400,
    message: "The course file has problems; nothing was saved",
    data: { ...data },
  });
}

export function documentTooLargeError() {
  return appError({ code: "DOCUMENT_TOO_LARGE", status: 400, message: "The document is too large" });
}

export function questionNotFoundError() {
  return appError({ code: "QUESTION_NOT_FOUND", status: 404, message: "Question not found" });
}

/** A field that doesn't fit the question's pool, such as an explanation on an exam question. */
export function questionFieldsDontFitError(message = "That field doesn't fit this question") {
  return appError({ code: "QUESTION_FIELDS_DONT_FIT", status: 400, message });
}

/** A lesson quiz question needs a quiz lesson. */
export function lessonNotQuizError() {
  return appError({ code: "LESSON_NOT_QUIZ", status: 400, message: "Questions can only be added to a quiz lesson" });
}

/** A lesson quiz holds at most QUIZ_QUESTIONS_MAX questions, so a learner's submit always fits one request. */
export function quizFullError(max: number) {
  return appError({ code: "QUIZ_FULL", status: 409, message: `A quiz holds at most ${max} questions`, data: { max } });
}

/**
 * The change would leave a published or unpublished course with fewer than 2 x questions per try live exam
 * questions (removing a question or a section, or raising the questions per try).
 */
export function examPoolTooSmallError(details: { size: number; minimum: number }) {
  return appError({
    code: "EXAM_POOL_TOO_SMALL",
    status: 409,
    message: `The exam pool needs at least ${details.minimum} questions`,
    data: details,
  });
}

/** Publish refused: the course breaks one or more publish rules (codes in shared/courses.ts PUBLISH_PROBLEMS). */
export function courseNotReadyError(problems: readonly string[]) {
  return appError({
    code: "COURSE_NOT_READY",
    status: 409,
    message: "The course isn't ready to publish",
    data: { problems },
  });
}

/** A wrong status change: publishing a published course, or unpublishing one that isn't published. */
export function invalidCourseStateError(message: string) {
  return sharedError({ code: "INVALID_STATE", message });
}

/**
 * The saved document adds an image that is no longer stored: an upload nothing saved for 7 days is removed by the
 * daily cleanup (M13, decision 0036). Saving it would leave a broken image, so the author uploads it again. `srcs`
 * are the image addresses as the editor shows them.
 */
export function imageMissingError(srcs: string[]) {
  return appError({
    code: "IMAGE_MISSING",
    status: 409,
    message: "An image in this document is no longer stored",
    data: { srcs },
  });
}

/**
 * A course that has left draft is edited only through its private update (M23, decision 0059): start one first (Start
 * update). Also when the update was published or discarded while this edit was on its way.
 */
export function updateNotStartedError() {
  return appError({ code: "UPDATE_NOT_STARTED", status: 409, message: "Start an update to edit this course" });
}

/** The course already has an open update (one per course). */
export function updateAlreadyOpenError() {
  return appError({ code: "UPDATE_ALREADY_OPEN", status: 409, message: "This course already has an update in progress" });
}

/** A draft has no update: it is edited directly until it is first published. */
export function courseIsDraftError() {
  return sharedError({ code: "INVALID_STATE", message: "A draft is edited directly; updates are for published courses" });
}

/** The course has no open update to review, publish or discard. */
export function updateNotFoundError() {
  return appError({ code: "UPDATE_NOT_FOUND", status: 404, message: "This course has no update in progress" });
}

/** A live write raced an update being started: the course is now edited through its update. */
export function courseChangedError() {
  return sharedError({ code: "VERSION_CONFLICT", message: "The course changed; reload and try again" });
}
