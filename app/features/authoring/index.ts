// Public door of the app's authoring feature (the author area).
export { default as CategoryManager } from "./CategoryManager.vue";
export { default as CourseOutline } from "./CourseOutline.vue";
export { default as DurationInput } from "./DurationInput.vue";
export { default as CoverPanel } from "./CoverPanel.vue";
export { default as ExamQuestionPool } from "./ExamQuestionPool.vue";
export { default as FilePickButton } from "./FilePickButton.vue";
export { default as LessonBodyEditor } from "./LessonBodyEditor.vue";
export { default as LessonQuizEditor } from "./LessonQuizEditor.vue";
export { default as MarkdownEditor } from "./MarkdownEditor.vue";
export { default as NewCourseForm } from "./NewCourseForm.vue";
export { default as QuestionForm } from "./QuestionForm.vue";
export { lessonEditFormSchema, lessonFormSchema } from "./form-schemas";
export { LESSON_TYPE_ICONS } from "./lesson-types";
export type { LessonEditFormData, LessonFormData } from "./form-schemas";
export { missingImageNumbers, missingImageSrcs } from "./missing-images";
export { authoringErrorMessage, publishCheckDoneMessage, publishProblemMessage } from "./messages";
export { useAuthorErrors } from "./useAuthorErrors";
