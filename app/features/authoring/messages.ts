import type { PublishProblem } from "#shared/courses";

// Messages for the author procedures' error codes (server/features/courses/courses.errors.ts and shared codes).

const MESSAGES: Record<string, string> = {
  VERSION_CONFLICT: "This changed in another tab or window.",
  SLUG_TAKEN: "That slug is already used. Choose another one.",
  CATEGORY_NAME_TAKEN: "A category with that name already exists.",
  CATEGORY_IN_USE: "A course uses this category. Move its courses to another category first.",
  CATEGORY_NOT_FOUND: "That category no longer exists. Pick another one.",
  CATEGORY_REQUIRED: "A published course needs a category.",
  COURSE_NOT_FOUND: "This course no longer exists.",
  SECTION_NOT_FOUND: "That section no longer exists. Reload the page.",
  LESSON_NOT_FOUND: "This lesson no longer exists.",
  INVALID_STATE: "The course was published, unpublished or changed in another tab or window. Reload the page.",
  COURSE_HAS_LEARNERS: "Learners have used this course, so it can't be deleted. Unpublish it instead.",
  LESSON_FIELDS_DONT_FIT: "That doesn't fit this lesson type.",
  FILE_TYPE_NOT_ALLOWED: "This file type is not allowed. Use PNG, JPEG or WebP images, or a PDF.",
  PAYLOAD_TOO_LARGE: "That is too large to send. Files can be at most 2 MB (images) or 10 MB (PDFs).",
  DOCUMENT_TOO_LARGE: "The document is too large. Split it into two lessons.",
  IMAGE_MISSING: "An image in this document is no longer stored, because it was left unsaved for over 7 days. Delete it, upload it again, then save.",
  QUESTION_NOT_FOUND: "That question no longer exists. The list was reloaded.",
  QUESTION_FIELDS_DONT_FIT: "That doesn't fit this question. Exam questions have no explanation.",
  LESSON_NOT_QUIZ: "Questions can only be added to a quiz lesson.",
  QUIZ_FULL: "A quiz holds at most 100 questions. Split it into two quiz lessons.",
  EXAM_POOL_TOO_SMALL: "The course is live, so its exam pool can't hold fewer than twice the questions per try. Add questions first.",
  COURSE_NOT_READY: "The course isn't ready to publish yet. See the list under Publishing.",
  SLUG_LOCKED: "The slug can't change after the course was first published, so old links keep working.",
  VALIDATION_FAILED: "Check the fields and try again.",
  UNAUTHENTICATED: "Your session ended. Sign in again.",
  FORBIDDEN: "This area is for the course author only.",
  RATE_LIMITED: "Too many requests. Wait a minute and try again.",
};

export function authoringErrorMessage(code: string) {
  return MESSAGES[code] ?? "Something went wrong. Try again.";
}

const PUBLISH_PROBLEM_MESSAGES: Record<PublishProblem, string> = {
  CATEGORY_MISSING: "Choose a category.",
  NO_LESSONS: "Add at least one lesson.",
  QUIZ_WITHOUT_QUESTIONS: "Every quiz lesson needs at least one question.",
  EXAM_POOL_TOO_SMALL: "The final exam pool needs at least twice the questions per try.",
};

const PUBLISH_CHECK_DONE_MESSAGES: Record<PublishProblem, string> = {
  CATEGORY_MISSING: "A category is chosen.",
  NO_LESSONS: "The course has lessons.",
  QUIZ_WITHOUT_QUESTIONS: "Every quiz has questions.",
  EXAM_POOL_TOO_SMALL: "The final exam pool is full.",
};

/** The publish check, worded as done: the course no longer has this problem. */
export function publishCheckDoneMessage(problem: PublishProblem) {
  return PUBLISH_CHECK_DONE_MESSAGES[problem];
}

/** What the author must still do before publishing (codes from the server's publish rules). */
export function publishProblemMessage(problem: PublishProblem) {
  return PUBLISH_PROBLEM_MESSAGES[problem];
}
