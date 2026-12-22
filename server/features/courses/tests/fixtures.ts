// Course test helpers: an author context and quick ways to build a course outline through the real services.
import { vi } from "vitest";
import type { QuestionInput } from "#shared/questions";
import type { Db } from "#server/utils/db";
import { createCategory } from "#server/features/courses/categories.service";
import { runBatch } from "#server/utils/batch";
import { newId } from "#server/utils/ids";
import { LIVE_CONTENT } from "#server/features/courses/content-target";
import { publishCourseUpdate, startCourseUpdate } from "#server/features/courses/course-updates.service";
import { createCourse, getCourseView, updateCourse } from "#server/features/courses/courses.service";
import { insertLessonStatement } from "#server/features/courses/lessons.repository";
import type { AuthorContext } from "#server/features/courses/courses.types";
import { createLesson } from "#server/features/courses/lessons.service";
import { createQuestion } from "#server/features/courses/questions.service";
import { createSection } from "#server/features/courses/sections.service";

export const NOW = Date.parse("2026-12-11T00:00:00Z");

export function authorContext(db: Db) {
  const afterCommit = vi.fn<(outboxIds: string[]) => void>();
  const context: AuthorContext = { db, actorId: "author-1", requestId: "request-1", now: NOW, afterCommit };
  return { ...context, afterCommit };
}

export async function errorOf(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    return error as { code?: string; status?: number; message?: string; data?: Record<string, unknown> };
  }
  throw new Error("expected an error");
}

interface BuildCourseOptions {
  db: Db;
  title?: string;
}

/** A draft course with one section holding a video lesson and a document lesson. */
export async function buildCourse(options: BuildCourseOptions) {
  const { db, title = "Intro to SQL" } = options;
  const context = authorContext(db);
  const course = await createCourse({ ...context, input: { title } });
  const withSection = await createSection({ ...context, input: { courseId: course.id, title: "Basics" } });
  const section = withSection.sections[0]!;
  const video = await createLesson({
    ...context,
    input: { type: "video", sectionId: section.id, title: "Welcome", durationSeconds: 300, video: { source: "youtube", ref: "dQw4w9WgXcQ" } },
  });
  const document = await createLesson({
    ...context,
    input: { type: "document", sectionId: section.id, title: "Reading", durationSeconds: 600 },
  });
  return { courseId: course.id, sectionId: section.id, videoId: video.id, documentId: document.id };
}

/** Bytes that start like a real PNG, JPEG or PDF file. */
export const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3]);
export const PDF_BYTES = new TextEncoder().encode("%PDF-1.7\n%test\n");

interface FileOfOptions {
  bytes: Uint8Array;
  name: string;
  type: string;
}

export function fileOf(options: FileOfOptions) {
  const { bytes, name, type } = options;
  return new File([new Uint8Array(bytes)], name, { type });
}

interface SingleChoiceOptions {
  n?: number;
  explanation?: string | null;
}

/** A single-choice question; `n` makes each prompt different. */
export function singleChoice(options: SingleChoiceOptions = {}): QuestionInput {
  const { n = 1, explanation = null } = options;
  return {
    type: "single",
    prompt: `Question ${n}?`,
    explanation,
    choices: [{ text: "Yes", correct: true }, { text: "No", correct: false }],
  };
}

export interface PublishableCourseOptions {
  /** A label for the course's category (category names and slugs are unique). */
  key?: string;
  /** The course title. Titles may repeat (decision 0054). Default: "Intro to SQL". */
  title?: string;
  /** Exam questions to add to the course's one section. Default: 20 (the minimum at 10 per try). */
  poolSize?: number;
  /** The exam switch (M21). Default: on, as every exam test needs; new courses start with it off. */
  examEnabled?: boolean;
}

interface BuildPublishableCourseOptions extends PublishableCourseOptions {
  db: Db;
}

/**
 * A draft course that can be published: a category, one section with a video lesson, the exam on (unless
 * `examEnabled: false`) at 10 questions per try, and a pool of `poolSize` exam questions in that section.
 */
export async function buildPublishableCourse(input: BuildPublishableCourseOptions) {
  const { db, ...options } = input;
  const { key = "ready-course", title = "Intro to SQL", poolSize = 20, examEnabled = true } = options;
  const context = authorContext(db);
  const ids = await buildCourse({ db, title });
  const category = await createCategory({ ...context, input: { name: `Category ${key}`, slug: `category-${key}` } });
  const course = await getCourseView({ db, actorId: "author-1", id: ids.courseId });
  await updateCourse({
    ...context,
    input: { id: ids.courseId, expectedVersion: course.version, title: course.title, summary: "", description: "", categoryId: category.id, examQuestionsPerTry: 10, examEnabled },
  });
  const questionIds: string[] = [];
  for (let n = 1; n <= poolSize; n += 1) {
    const question = await createQuestion({ ...context, input: { pool: "exam", sectionId: ids.sectionId, question: singleChoice({
      n,
    }) } });
    questionIds.push(question.id);
  }
  const view = await getCourseView({ db, actorId: "author-1", id: ids.courseId });
  return { ...ids, categoryId: category.id, questionIds, version: view.version };
}

interface ChangeLiveCourseOptions {
  db: Db;
  courseId: string;
  change: () => Promise<unknown>;
}

/**
 * Changes a course the way an author must once it has left draft (M23, decision 0059): start an update (unless one is
 * open), make the change through the usual services (they write the update), then publish it. A draft is changed
 * directly. The change reads versions with getCourseView or getLesson, which show the update.
 */
export async function changeLiveCourse(options: ChangeLiveCourseOptions) {
  const { db, courseId, change } = options;
  const context = authorContext(db);
  const before = await getCourseView({ db, actorId: "author-1", id: courseId });
  if (before.status === "draft") {
    await change();
    return;
  }
  if (!before.update) await startCourseUpdate({ ...context, input: { courseId, expectedVersion: before.liveVersion } });
  await change();
  const view = await getCourseView({ db, actorId: "author-1", id: courseId });
  await publishCourseUpdate({ ...context, input: { courseId, expectedVersion: view.version } });
}

interface InsertEmptyLiveQuizOptions {
  db: Db;
  courseId: string;
  sectionId: string;
  title?: string;
}

/**
 * Adds a live quiz lesson with no questions straight to a course that has left draft: the state a course published
 * before M23 can still be in (publish now refuses an empty quiz, also in an update). Returns its id.
 */
export async function insertEmptyLiveQuiz(options: InsertEmptyLiveQuizOptions) {
  const { db, courseId, sectionId, title = "Empty" } = options;
  const id = newId();
  const statement = insertLessonStatement({
    db, target: LIVE_CONTENT, id, courseId, sectionId, type: "quiz", title, durationSeconds: 60, videoSource: null, videoRef: null, documentBody: null, now: NOW,
  });
  await runBatch({ db, steps: [{ statement }] });
  return id;
}
