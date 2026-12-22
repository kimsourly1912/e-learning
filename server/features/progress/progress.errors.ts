import { appError } from "#server/utils/errors";

// Progress error codes. A missing or hidden course or lesson reuses the courses feature's COURSE_NOT_FOUND and
// LESSON_NOT_FOUND (from its index.ts), so the player shows one message for each wherever it comes from.

/**
 * Another heartbeat (a second tab) or a carryover changed this lesson's progress after it was read, so nothing was
 * saved. The player just sends its next beat.
 */
export function progressChangedError() {
  return appError({
    code: "PROGRESS_CHANGED",
    status: 409,
    message: "Progress changed in another tab; it will save with the next update",
  });
}

/** The document lesson has no PDF (or the file is gone). */
export function pdfNotFoundError() {
  return appError({ code: "PDF_NOT_FOUND", status: 404, message: "This lesson has no PDF" });
}

/**
 * The quiz was edited (a question added, removed or changed) after the learner opened it, so the answers can't be
 * graded. Nothing was saved; the page reloads the quiz.
 */
export function quizChangedError() {
  return appError({
    code: "QUIZ_CHANGED",
    status: 409,
    message: "This quiz was updated. Reload it to see the latest questions.",
  });
}
