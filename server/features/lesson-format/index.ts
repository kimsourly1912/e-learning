// Public door of the lesson-format feature (M18): the public check of lesson files. Other code imports from here only.
export { checkLessonFile } from "./lesson-format.service";
export type { LessonFileCheck } from "./lesson-format.service";
export { CHECK_MAX_BYTES, declaredTooLarge, readCheckRequest, tooLarge } from "./lesson-format.rules";
export type { CheckRequest } from "./lesson-format.rules";
