import type { CourseUpdateReview, CourseUpdateWarning } from "#shared/contracts/course-update";

// How a private update (M23, decision 0059) is worded on the Review screen: field names in plain words, never column
// names, and the two warnings with their learner counts.

/** The server names changed fields by column. These are the words an author reads. */
const FIELD_LABELS: Record<string, string> = {
  // The course
  title: "Title",
  summary: "Summary",
  description: "Description",
  coverKey: "Cover image changed",
  categoryId: "Category",
  examEnabled: "Final exam on or off",
  examQuestionsPerTry: "Questions per exam try",
  // Sections and lessons
  slug: "Title",
  durationSeconds: "Length",
  videoSource: "Video",
  videoRef: "Video",
  documentBody: "Text changed",
  pdfKey: "PDF changed / removed",
  sectionId: "Moved to another section",
  sortOrder: "Position",
  // Questions
  lessonId: "Moved to another quiz",
  type: "Question type",
  prompt: "Question",
  contentJson: "Choices",
  answerKeyJson: "Correct answer",
  explanation: "Explanation",
};

export function reviewFieldLabel(field: string) {
  return FIELD_LABELS[field] ?? field;
}

/** The labels of changed fields, each once and in order (the title and its hidden address count as one). */
export function reviewFieldLabels(fields: readonly string[]) {
  return [...new Set(fields.map(reviewFieldLabel))];
}

/** Shown once under the Review lists: a course file uploads its pictures again, so they always look changed. */
export const REVIEW_FILE_HINT = "After a replace from a course file, the cover and lessons with images show as changed even when the pictures are the same.";

interface PluralOptions {
  count: number;
  one: string;
  many: string;
}

function plural(options: PluralOptions) {
  const { count, one, many } = options;
  return `${count} ${count === 1 ? one : many}`;
}

/** What publishing does to learners who started the course and haven't finished it. Publishing is still allowed. */
export function reviewWarningMessage(warning: CourseUpdateWarning) {
  const lessons = plural({ count: warning.lessons, one: "lesson", many: "lessons" });
  const learners = plural({ count: warning.learnersInProgress, one: "learner is", many: "learners are" });
  const who = warning.learnersInProgress === 0 ? "No learner is in progress." : `${learners} still in progress.`;
  return warning.code === "LESSONS_ADDED"
    ? `${lessons} added. ${who} They will have more to do before they finish.`
    : `${lessons} removed. ${who} They lose their progress on ${warning.lessons === 1 ? "it" : "them"}.`;
}

const LESSON_TYPE_WORDS = { video: "video", document: "document", quiz: "quiz" } as const;

export interface ReviewGroup {
  key: "sections" | "lessons" | "questions";
  title: string;
  added: string[];
  changed: { label: string; fields: string[] }[];
  removed: string[];
}

type Item<K extends ReviewGroup["key"]> = CourseUpdateReview[K]["added"][number];

function section(item: Item<"sections">) {
  return item.title;
}

function lesson(item: Item<"lessons">) {
  return `${item.title} (${LESSON_TYPE_WORDS[item.type]})`;
}

function question(item: Item<"questions">) {
  return item.pool === "exam" ? `${item.prompt} (exam question)` : `${item.prompt} (quiz: ${item.lessonTitle ?? "removed lesson"})`;
}

function group<T>(options: { key: ReviewGroup["key"]; title: string; changes: { added: T[]; changed: { item: T; fields: string[] }[]; removed: T[] }; label: (item: T) => string }): ReviewGroup {
  const { key, title, changes, label } = options;
  return {
    key,
    title,
    added: changes.added.map(label),
    changed: changes.changed.map((entry) => ({ label: label(entry.item), fields: reviewFieldLabels(entry.fields) })),
    removed: changes.removed.map(label),
  };
}

/** The review's sections, lessons and questions as lines an author reads, in that order. */
export function reviewGroups(review: CourseUpdateReview): ReviewGroup[] {
  return [
    group({ key: "sections", title: "Sections", changes: review.sections, label: section }),
    group({ key: "lessons", title: "Lessons", changes: review.lessons, label: lesson }),
    group({ key: "questions", title: "Questions", changes: review.questions, label: question }),
  ];
}

/** True when publishing would change nothing a learner sees. */
export function reviewIsEmpty(review: CourseUpdateReview) {
  return review.courseFields.length === 0
    && review.examPool.before === review.examPool.after
    && reviewGroups(review).every((entry) => entry.added.length + entry.changed.length + entry.removed.length === 0);
}
