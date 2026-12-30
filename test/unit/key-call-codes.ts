// Every error code the calls made with an API key can answer. The API reference (docs-pages.test.ts) and the agent skill
// (course-format-files.test.ts) must each say what to do about every one.
export const KEY_CALL_CODES = [
  "VALIDATION_FAILED",
  "COURSE_FILE_INVALID",
  "API_KEY_INVALID",
  "FORBIDDEN",
  "COURSE_NOT_FOUND",
  "CATEGORY_NOT_FOUND",
  "VERSION_CONFLICT",
  "COURSE_NOT_DRAFT",
  "COURSE_ARCHIVED",
  "COURSE_HAS_LEARNERS",
  "LENGTH_REQUIRED",
  "PAYLOAD_TOO_LARGE",
  "UNSUPPORTED_MEDIA_TYPE",
  "RATE_LIMITED",
  "INTERNAL",
  "UNAVAILABLE",
] as const;
