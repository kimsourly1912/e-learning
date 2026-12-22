import type {
  ExamPoolView,
  LessonQuizView,
  QuestionCreateInput,
  QuestionReorderInput,
  QuestionUpdateInput,
  QuestionVersionInput,
} from "#shared/contracts/question";
import type { QuestionInput } from "#shared/questions";
import { examPoolMinimum } from "#shared/questions";
import { QUIZ_QUESTIONS_MAX } from "#shared/quizzes";
import { auditEventStatement } from "#server/features/audit";
import type { AuditMetadata } from "#server/features/audit";
import { isBatchGuardError } from "#server/utils/batch";
import type { BatchStep } from "#server/utils/batch";
import type { Db } from "#server/utils/db";
import { isForeignKeyViolation } from "#server/utils/db-errors";
import { newId } from "#server/utils/ids";
import { randomToken, shuffled } from "#server/utils/random";
import {
  examPoolTooSmallError,
  lessonNotFoundError,
  lessonNotQuizError,
  questionFieldsDontFitError,
  questionNotFoundError,
  quizFullError,
  sectionNotFoundError,
  staleOrderError,
  versionConflictError,
} from "./courses.errors";
import { LIVE_CONTENT } from "./content-target";
import { courseIdOf, editTargetOf, readTargetOf, runContentBatch } from "./content-target.service";
import type { CourseTarget } from "./content-target.service";
import { toQuestionView } from "./courses.mappers";
import type { AuthorContext } from "./courses.types";
import { findLesson, touchLiveQuizLessonStatement, updateLessonStatement } from "./lessons.repository";
import type { LessonRow } from "./lessons.repository";
import { sameIds } from "./order.rules";
import {
  countLiveExamPool,
  deleteQuestionStatement,
  findQuestion,
  insertQuestionStatement,
  listLiveExamPool,
  listLiveQuestionsOfLesson,
  setQuestionOrderStatement,
  softRemoveQuestionStatement,
  updateQuestionStatement,
} from "./questions.repository";
import type { QuestionRow } from "./questions.repository";
import { encodeQuestion } from "./questions.rules";
import { findSection, listLiveSections, touchLiveSectionStatement } from "./sections.repository";

// Quiz and exam pool questions (author only). A lesson quiz question belongs to a live quiz lesson; an exam
// question belongs to a live section and tests it. Once a course left draft its pool must keep at least
// 2 x questions per try live questions: removes that would break that are refused (409 EXAM_POOL_TOO_SMALL),
// checked here first and again inside the remove's SQL.

/** The target of a lesson's course, or 404 LESSON_NOT_FOUND. */
async function lessonTarget(options: { db: Db; actorId: string; lessonId: string; read?: boolean }) {
  const { db, actorId, lessonId, read = false } = options;
  const courseId = await courseIdOf({ db, actorId, kind: "lesson", id: lessonId });
  if (!courseId) throw lessonNotFoundError();
  return read ? readTargetOf({ db, actorId, courseId }) : editTargetOf({ db, actorId, courseId });
}

interface RequireLiveQuizLessonOptions {
  db: Db;
  target: CourseTarget;
  id: string;
}

async function requireLiveQuizLesson(options: RequireLiveQuizLessonOptions): Promise<LessonRow> {
  const { db, target, id } = options;
  const lesson = await findLesson({ db, target: target.content, id });
  if (!lesson || lesson.removedAt !== null) throw lessonNotFoundError();
  if (lesson.type !== "quiz") throw lessonNotQuizError();
  return lesson;
}

interface RequireLiveSectionOptions {
  db: Db;
  target: CourseTarget;
  id: string;
}

async function requireLiveSection(options: RequireLiveSectionOptions) {
  const { db, target, id } = options;
  const section = await findSection({ db, target: target.content, id });
  if (!section || section.removedAt !== null || section.courseId !== target.course.id) throw sectionNotFoundError();
  return section;
}

/**
 * The target of a question's course and the question there, live with a live lesson or section, or 404
 * QUESTION_NOT_FOUND.
 */
async function requireQuestionTarget(options: { db: Db; actorId: string; id: string; read?: boolean }): Promise<{ target: CourseTarget; question: QuestionRow }> {
  const { db, actorId, id, read = false } = options;
  const courseId = await courseIdOf({ db, actorId, kind: "question", id });
  if (!courseId) throw questionNotFoundError();
  const target = read ? await readTargetOf({ db, actorId, courseId }) : await editTargetOf({ db, actorId, courseId });
  const question = await findQuestion({ db, target: target.content, id });
  if (!question || question.removedAt !== null) throw questionNotFoundError();
  const parent = question.lessonId !== null
    ? await findLesson({ db, target: target.content, id: question.lessonId })
    : await findSection({ db, target: target.content, id: question.sectionId ?? "" });
  if (!parent || parent.removedAt !== null) throw questionNotFoundError();
  return { target, question };
}

interface QuestionConflictOrMissingOptions {
  db: Db;
  target: CourseTarget;
  id: string;
}

async function questionConflictOrMissing(options: QuestionConflictOrMissingOptions) {
  const { db, target, id } = options;
  const question = await findQuestion({ db, target: target.content, id });
  if (!question || question.removedAt !== null) return questionNotFoundError();
  return versionConflictError(question.version);
}

interface CheckFitsPoolOptions {
  pool: QuestionRow["pool"];
  question: QuestionInput;
}

/** Exam questions are never explained to the learner (spec), so they carry no explanation. */
function checkFitsPool(options: CheckFitsPoolOptions) {
  const { pool, question } = options;
  if (pool === "exam" && question.explanation !== null && question.explanation !== "") {
    throw questionFieldsDontFitError("Exam questions have no explanation");
  }
}

/** Choice ids: "c" and 10 random characters (about 49 bits), new on every save (decision 0021). */
function newChoiceId() {
  return `c${randomToken(10)}`;
}

function encode(question: QuestionInput) {
  return encodeQuestion({ input: question, shuffle: shuffled, choiceId: newChoiceId });
}

interface AuditQuestionOptions {
  context: AuthorContext;
  action: string;
  questionId: string;
  target: CourseTarget;
  metadata?: AuditMetadata;
}

function auditQuestion(input: AuditQuestionOptions) {
  const { context, ...options } = input;
  const { db, actorId, requestId, now } = context;
  const { action, questionId, target, metadata } = options;
  const withUpdate = target.update ? { ...metadata, update: true } : metadata;
  return auditEventStatement({ db, actorId, action, targetType: "question", targetId: questionId, metadata: withUpdate, requestId, now });
}

/** A question as the author edits it: its open update's copy while the course has one (M23). */
export async function getQuestion(options: { db: Db; actorId: string; id: string }) {
  const { db, actorId, id } = options;
  return toQuestionView((await requireQuestionTarget({ db, actorId, id, read: true })).question);
}

/** A quiz lesson's live questions in order, with the lesson version that covers their order (the update's, M23). */
export async function getLessonQuiz(options: { db: Db; actorId: string; lessonId: string }): Promise<LessonQuizView> {
  const { db, actorId, lessonId } = options;
  const target = await lessonTarget({ db, actorId, lessonId, read: true });
  const lesson = await requireLiveQuizLesson({ db, target, id: lessonId });
  const rows = await listLiveQuestionsOfLesson({ db, target: target.content, lessonId });
  return { lessonId, lessonVersion: lesson.version, questions: rows.map(toQuestionView) };
}

/**
 * The course's live exam pool grouped by live section (in course order), with its size and minimum: the open update's
 * while there is one (M23), whose minimum publish checks.
 */
export async function getExamPool(options: { db: Db; actorId: string; courseId: string }): Promise<ExamPoolView> {
  const { db, actorId, courseId } = options;
  const target = await readTargetOf({ db, actorId, courseId });
  const { course, update } = target;
  const settings = update ?? course;
  const [sections, rows] = await Promise.all([
    listLiveSections({ db, target: target.content, courseId }),
    listLiveExamPool({ db, target: target.content, courseId }),
  ]);
  return {
    courseId,
    courseVersion: update ? update.version : course.version,
    examQuestionsPerTry: settings.examQuestionsPerTry,
    size: rows.length,
    minimum: examPoolMinimum(settings.examQuestionsPerTry),
    examEnabled: settings.examEnabled,
    minimumEnforced: !update && course.status !== "draft" && course.examEnabled,
    sections: sections.map((section) => ({
      id: section.id,
      title: section.title,
      questions: rows.filter((row) => row.sectionId === section.id).map(toQuestionView),
    })),
  };
}

export interface CreateQuestionOptions extends AuthorContext {
  input: QuestionCreateInput;
}

/**
 * Adds a question at the end of a quiz lesson, or to the exam pool of a section. The parent's live check runs
 * inside the batch (a guarded touch), and the two-column keys refuse a parent of another course.
 */
export async function createQuestion(options: CreateQuestionOptions) {
  const { input, ...context } = options;
  const { db, actorId, now } = context;
  const id = newId();
  checkFitsPool({ pool: input.pool, question: input.question });
  const fields = encode(input.question);

  let parentStep: BatchStep;
  let courseId: string;
  let parent: { lessonId: string } | { sectionId: string };
  let target: CourseTarget;
  if (input.pool === "lesson") {
    target = await lessonTarget({ db, actorId, lessonId: input.lessonId });
    const lesson = await requireLiveQuizLesson({ db, target, id: input.lessonId });
    // A learner sends one answer per question in one request (M9), so a quiz has a ceiling. Checked here only: the
    // single author would need two tabs racing at the limit to pass it, and a quiz over it is refused at submit.
    if ((await listLiveQuestionsOfLesson({ db, target: target.content, lessonId: lesson.id })).length >= QUIZ_QUESTIONS_MAX) {
      throw quizFullError(QUIZ_QUESTIONS_MAX);
    }
    courseId = lesson.courseId;
    parent = { lessonId: lesson.id };
    parentStep = { statement: touchLiveQuizLessonStatement({ db, target: target.content, id: lesson.id, courseId, now }), expectRows: 1 };
  } else {
    const sectionCourseId = await courseIdOf({ db, actorId, kind: "section", id: input.sectionId });
    if (!sectionCourseId) throw sectionNotFoundError();
    target = await editTargetOf({ db, actorId, courseId: sectionCourseId });
    const section = await requireLiveSection({ db, target, id: input.sectionId });
    courseId = section.courseId;
    parent = { sectionId: section.id };
    parentStep = { statement: touchLiveSectionStatement({ db, target: target.content, id: section.id, courseId, now }), expectRows: 1 };
  }

  try {
    await runContentBatch({
      db,
      target,
      now,
      steps: [
        parentStep,
        { statement: insertQuestionStatement({ db, target: target.content, id, courseId, parent, fields, now }) },
        { statement: auditQuestion({
          context,
          action: "question.create",
          questionId: id,
          target,
          metadata: { ...parent, pool: input.pool, type: fields.type },
        }) },
      ],
    });
  } catch (error) {
    if (isBatchGuardError(error)) throw input.pool === "lesson" ? lessonNotFoundError() : sectionNotFoundError();
    throw error;
  }
  return getQuestion({ db, actorId, id });
}

export interface UpdateQuestionOptions extends AuthorContext {
  input: QuestionUpdateInput;
}

/**
 * Saves a question (its type may change). An exam question may move to another live section of the same course;
 * the move doesn't change the pool size. Exam tries copy their questions when they start (M10), so an edit never
 * changes a try in progress.
 */
export async function updateQuestion(options: UpdateQuestionOptions) {
  const { input, ...context } = options;
  const { db, actorId, now } = context;
  const { target, question } = await requireQuestionTarget({ db, actorId, id: input.id });
  if (question.version !== input.expectedVersion) throw versionConflictError(question.version);
  checkFitsPool({ pool: question.pool, question: input.question });
  if (question.pool === "lesson" && input.sectionId !== undefined) {
    throw questionFieldsDontFitError("Lesson quiz questions have no section");
  }
  const content = target.content;

  const steps: BatchStep[] = [];
  let sectionId: string | undefined;
  if (question.pool === "exam") {
    sectionId = input.sectionId ?? question.sectionId ?? undefined;
    const section = await requireLiveSection({ db, target, id: sectionId ?? "" });
    // Proves inside the batch that the target section is still live.
    steps.push({ statement: touchLiveSectionStatement({ db, target: content, id: section.id, courseId: question.courseId, now }), expectRows: 1 });
  }
  const fields = encode(input.question);
  steps.push(
    { statement: updateQuestionStatement({ db, target: content, id: question.id, expectedVersion: input.expectedVersion, fields, sectionId, now }), expectRows: 1 },
    { statement: auditQuestion({
      context,
      action: "question.update",
      questionId: question.id,
      target,
      metadata: { type: fields.type },
    }) },
  );

  try {
    await runContentBatch({ db, target, now, steps });
  } catch (error) {
    if (!isBatchGuardError(error)) throw error;
    if (sectionId !== undefined) await requireLiveSection({ db, target, id: sectionId });
    throw await questionConflictOrMissing({ db, target, id: question.id });
  }
  return getQuestion({ db, actorId, id: question.id });
}

export interface RemoveQuestionOptions extends AuthorContext {
  input: QuestionVersionInput;
}

interface CheckPoolAfterRemoveOptions {
  db: Db;
  target: CourseTarget;
  question: QuestionRow;
}

/**
 * 409 EXAM_POOL_TOO_SMALL if removing one live exam question would take a non-draft course with the exam on below its
 * minimum. Never inside an update (M23): publish checks the pool. Since M23 a course that has left draft is edited only
 * through its update, so this no longer runs on live rows; it stays as the last guard.
 */
async function checkPoolAfterRemove(options: CheckPoolAfterRemoveOptions) {
  const { db, target, question } = options;
  if (question.pool !== "exam" || target.update) return;
  const course = target.course;
  if (course.status === "draft" || !course.examEnabled) return;
  const size = await countLiveExamPool({ db, target: LIVE_CONTENT, courseId: course.id });
  const minimum = examPoolMinimum(course.examQuestionsPerTry);
  if (size - 1 < minimum) throw examPoolTooSmallError({ size, minimum });
}

/**
 * Removes a question. Inside an update (M23) the update's row is deleted; publish soft-removes the live one. In a
 * draft, while nothing refers to it, it is deleted. Once exam tries copied it (M10), the restrict key refuses the delete
 * and it is soft-removed instead (decision 0016). An exam question of a published or unpublished course can't be
 * removed if the pool would fall below 2 x questions per try (spec, plan M5).
 */
export async function removeQuestion(options: RemoveQuestionOptions) {
  const { input, ...context } = options;
  const { db, actorId, now } = context;
  const { id, expectedVersion } = input;
  const { target, question } = await requireQuestionTarget({ db, actorId, id });
  if (question.version !== expectedVersion) throw versionConflictError(question.version);
  await checkPoolAfterRemove({ db, target, question });

  /** After a guard failed: missing, stale, or the pool shrank in between. */
  async function explain() {
    const latest = await findQuestion({ db, target: target.content, id });
    if (latest && latest.removedAt === null && latest.version === expectedVersion) await checkPoolAfterRemove({
      db,
      target,
      question: latest,
    });
    return questionConflictOrMissing({ db, target, id });
  }

  try {
    await runContentBatch({
      db,
      target,
      now,
      steps: [
        { statement: deleteQuestionStatement({ db, target: target.content, id, expectedVersion }), expectRows: 1 },
        { statement: auditQuestion({
          context,
          action: "question.remove",
          questionId: id,
          target,
          metadata: { mode: "deleted", pool: question.pool },
        }) },
      ],
    });
  } catch (error) {
    if (isBatchGuardError(error)) throw await explain();
    if (!isForeignKeyViolation(error) || target.update) throw error;
    try {
      await runContentBatch({
        db,
        target,
        now,
        steps: [
          { statement: softRemoveQuestionStatement({ db, id, expectedVersion, now }), expectRows: 1 },
          { statement: auditQuestion({
            context,
            action: "question.remove",
            questionId: id,
            target,
            metadata: { mode: "removed", pool: question.pool },
          }) },
        ],
      });
    } catch (softError) {
      if (isBatchGuardError(softError)) throw await explain();
      throw softError;
    }
  }
  return { ok: true as const };
}

export interface ReorderQuestionsOptions extends AuthorContext {
  input: QuestionReorderInput;
}

/**
 * Puts a quiz lesson's questions in the given order. The list must be exactly the lesson's live questions, and the
 * lesson version must match (it covers the question order): otherwise 409, and the author reloads.
 */
export async function reorderQuestions(options: ReorderQuestionsOptions) {
  const { input, ...context } = options;
  const { db, actorId, now } = context;
  const { lessonId, expectedVersion, questionIds } = input;
  const target = await lessonTarget({ db, actorId, lessonId });
  const lesson = await requireLiveQuizLesson({ db, target, id: lessonId });
  if (lesson.version !== expectedVersion) throw versionConflictError(lesson.version);
  const content = target.content;
  const live = await listLiveQuestionsOfLesson({ db, target: content, lessonId });
  if (!sameIds({ current: live.map((question) => question.id), proposed: questionIds })) throw staleOrderError();

  try {
    await runContentBatch({
      db,
      target,
      now,
      steps: [
        { statement: updateLessonStatement({ db, target: content, id: lessonId, expectedVersion, changes: {}, now }), expectRows: 1 },
        ...questionIds.map((id, sortOrder) => ({ statement: setQuestionOrderStatement({ db, target: content, id, lessonId, sortOrder }), expectRows: 1 })),
        {
          statement: auditEventStatement({
            db, actorId: context.actorId, action: "question.reorder", targetType: "lesson", targetId: lessonId, metadata: { questions: questionIds.length }, requestId: context.requestId, now,
          }),
        },
      ],
    });
  } catch (error) {
    if (isBatchGuardError(error)) throw staleOrderError();
    throw error;
  }
  return getLessonQuiz({ db, actorId, lessonId });
}
