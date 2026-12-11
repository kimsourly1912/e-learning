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
  INVALID_STATE: "Only a draft course can be deleted. Unpublish it instead.",
  COURSE_HAS_LEARNERS: "Learners have used this course, so it can't be deleted. Unpublish it instead.",
  LESSON_FIELDS_DONT_FIT: "That doesn't fit this lesson type.",
  FILE_TYPE_NOT_ALLOWED: "This file type is not allowed. Use PNG, JPEG or WebP images, or a PDF.",
  PAYLOAD_TOO_LARGE: "That is too large to send. Files can be at most 2 MB (images) or 10 MB (PDFs).",
  DOCUMENT_TOO_LARGE: "The document is too large. Split it into two lessons.",
  VALIDATION_FAILED: "Check the fields and try again.",
  UNAUTHENTICATED: "Your session ended. Sign in again.",
  FORBIDDEN: "This area is for the course author only.",
  RATE_LIMITED: "Too many requests. Wait a minute and try again.",
};

export function authoringErrorMessage(code: string) {
  return MESSAGES[code] ?? "Something went wrong. Try again.";
}
