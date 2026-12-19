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
import { isBatchGuardError, runBatch } from "#server/utils/batch";
import type { BatchStep } from "#server/utils/batch";
import type { Db } from "#server/utils/db";
import { isForeignKeyViolation } from "#server/utils/db-errors";
import { newId } from "#server/utils/ids";
import { randomToken, shuffled } from "#server/utils/random";
import {
  courseNotFoundError,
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
import { toQuestionView } from "./courses.mappers";
import { findCourse } from "./courses.repository";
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

async function requireLiveQuizLesson(db: Db, id: string): Promise<LessonRow> {
  const lesson = await findLesson({ db, id });
  if (!lesson || lesson.removedAt !== null) throw lessonNotFoundError();
  if (lesson.type !== "quiz") throw lessonNotQuizError();
  return lesson;
}

async function requireLiveSection(db: Db, id: string) {
  const section = await findSection({ db, id });
  if (!section || section.removedAt !== null) throw sectionNotFoundError();
  return section;
}

/** A live question whose lesson or section is live too, or 404 QUESTION_NOT_FOUND. */
async function requireLiveQuestion(db: Db, id: string): Promise<QuestionRow> {
  const question = await findQuestion({ db, id });
  if (!question || question.removedAt !== null) throw questionNotFoundError();
  const parent = question.lessonId !== null
    ? await findLesson({ db, id: question.lessonId })
    : await findSection({ db, id: question.sectionId ?? "" });
  if (!parent || parent.removedAt !== null) throw questionNotFoundError();
  return question;
}

async function questionConflictOrMissing(db: Db, id: string) {
  const question = await findQuestion({ db, id });
  if (!question || question.removedAt !== null) return questionNotFoundError();
  return versionConflictError(question.version);
}

/** Exam questions are never explained to the learner (spec), so they carry no explanation. */
function checkFitsPool(pool: QuestionRow["pool"], question: QuestionInput) {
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

function auditQuestion(context: AuthorContext, options: { action: string; questionId: string; metadata?: AuditMetadata }) {
  const { db, actorId, requestId, now } = context;
  const { action, questionId, metadata } = options;
  return auditEventStatement({ db, actorId, action, targetType: "question", targetId: questionId, metadata, requestId, now });
}

export async function getQuestion(options: { db: Db; id: string }) {
  const { db, id } = options;
  return toQuestionView(await requireLiveQuestion(db, id));
}

/** A quiz lesson's live questions in order, with the lesson version that covers their order. */
export async function getLessonQuiz(options: { db: Db; lessonId: string }): Promise<LessonQuizView> {
  const { db, lessonId } = options;
  const lesson = await requireLiveQuizLesson(db, lessonId);
  const rows = await listLiveQuestionsOfLesson({ db, lessonId });
  return { lessonId, lessonVersion: lesson.version, questions: rows.map(toQuestionView) };
}

/** The course's live exam pool grouped by live section (in course order), with its size and minimum. */
export async function getExamPool(options: { db: Db; courseId: string }): Promise<ExamPoolView> {
  const { db, courseId } = options;
  const course = await findCourse({ db, id: courseId });
  if (!course) throw courseNotFoundError();
  const [sections, rows] = await Promise.all([listLiveSections({ db, courseId }), listLiveExamPool({ db, courseId })]);
  return {
    courseId,
    courseVersion: course.version,
    examQuestionsPerTry: course.examQuestionsPerTry,
    size: rows.length,
    minimum: examPoolMinimum(course.examQuestionsPerTry),
    examEnabled: course.examEnabled,
    minimumEnforced: course.status !== "draft" && course.examEnabled,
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
  const { db, now } = context;
  const id = newId();
  checkFitsPool(input.pool, input.question);
  const fields = encode(input.question);

  let parentStep: BatchStep;
  let courseId: string;
  let parent: { lessonId: string } | { sectionId: string };
  if (input.pool === "lesson") {
    const lesson = await requireLiveQuizLesson(db, input.lessonId);
    // A learner sends one answer per question in one request (M9), so a quiz has a ceiling. Checked here only: the
    // single author would need two tabs racing at the limit to pass it, and a quiz over it is refused at submit.
    if ((await listLiveQuestionsOfLesson({ db, lessonId: lesson.id })).length >= QUIZ_QUESTIONS_MAX) throw quizFullError(QUIZ_QUESTIONS_MAX);
    courseId = lesson.courseId;
    parent = { lessonId: lesson.id };
    parentStep = { statement: touchLiveQuizLessonStatement({ db, id: lesson.id, courseId, now }), expectRows: 1 };
  } else {
    const section = await requireLiveSection(db, input.sectionId);
    courseId = section.courseId;
    parent = { sectionId: section.id };
    parentStep = { statement: touchLiveSectionStatement({ db, id: section.id, courseId, now }), expectRows: 1 };
  }

  try {
    await runBatch({
      db,
      steps: [
        parentStep,
        { statement: insertQuestionStatement({ db, id, courseId, parent, fields, now }) },
        { statement: auditQuestion(context, { action: "question.create", questionId: id, metadata: { ...parent, pool: input.pool, type: fields.type } }) },
      ],
    });
  } catch (error) {
    if (isBatchGuardError(error)) throw input.pool === "lesson" ? lessonNotFoundError() : sectionNotFoundError();
    throw error;
  }
  return getQuestion({ db, id });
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
  const { db, now } = context;
  const question = await requireLiveQuestion(db, input.id);
  if (question.version !== input.expectedVersion) throw versionConflictError(question.version);
  checkFitsPool(question.pool, input.question);
  if (question.pool === "lesson" && input.sectionId !== undefined) {
    throw questionFieldsDontFitError("Lesson quiz questions have no section");
  }

  const steps: BatchStep[] = [];
  let sectionId: string | undefined;
  if (question.pool === "exam") {
    sectionId = input.sectionId ?? question.sectionId ?? undefined;
    const target = await requireLiveSection(db, sectionId ?? "");
    if (target.courseId !== question.courseId) throw sectionNotFoundError();
    // Proves inside the batch that the target section is still live.
    steps.push({ statement: touchLiveSectionStatement({ db, id: target.id, courseId: question.courseId, now }), expectRows: 1 });
  }
  const fields = encode(input.question);
  steps.push(
    { statement: updateQuestionStatement({ db, id: question.id, expectedVersion: input.expectedVersion, fields, sectionId, now }), expectRows: 1 },
    { statement: auditQuestion(context, { action: "question.update", questionId: question.id, metadata: { type: fields.type } }) },
  );

  try {
    await runBatch({ db, steps });
  } catch (error) {
    if (!isBatchGuardError(error)) throw error;
    if (sectionId !== undefined) await requireLiveSection(db, sectionId);
    throw await questionConflictOrMissing(db, question.id);
  }
  return getQuestion({ db, id: question.id });
}

export interface RemoveQuestionOptions extends AuthorContext {
  input: QuestionVersionInput;
}

/** 409 EXAM_POOL_TOO_SMALL if removing one exam question would take a non-draft course with the exam on below its minimum. */
async function checkPoolAfterRemove(db: Db, question: QuestionRow) {
  if (question.pool !== "exam") return;
  const course = await findCourse({ db, id: question.courseId });
  if (!course || course.status === "draft" || !course.examEnabled) return;
  const size = await countLiveExamPool({ db, courseId: course.id });
  const minimum = examPoolMinimum(course.examQuestionsPerTry);
  if (size - 1 < minimum) throw examPoolTooSmallError({ size, minimum });
}

/**
 * Removes a question. While nothing refers to it, it is deleted. Once exam tries copied it (M10), the restrict key
 * refuses the delete and it is soft-removed instead (decision 0016). An exam question of a published or
 * unpublished course can't be removed if the pool would fall below 2 x questions per try (spec, plan M5).
 */
export async function removeQuestion(options: RemoveQuestionOptions) {
  const { input, ...context } = options;
  const { db, now } = context;
  const { id, expectedVersion } = input;
  const question = await requireLiveQuestion(db, id);
  if (question.version !== expectedVersion) throw versionConflictError(question.version);
  await checkPoolAfterRemove(db, question);

  /** After a guard failed: missing, stale, or the pool shrank in between. */
  async function explain() {
    const latest = await findQuestion({ db, id });
    if (latest && latest.removedAt === null && latest.version === expectedVersion) await checkPoolAfterRemove(db, latest);
    return questionConflictOrMissing(db, id);
  }

  try {
    await runBatch({
      db,
      steps: [
        { statement: deleteQuestionStatement({ db, id, expectedVersion }), expectRows: 1 },
        { statement: auditQuestion(context, { action: "question.remove", questionId: id, metadata: { mode: "deleted", pool: question.pool } }) },
      ],
    });
  } catch (error) {
    if (isBatchGuardError(error)) throw await explain();
    if (!isForeignKeyViolation(error)) throw error;
    try {
      await runBatch({
        db,
        steps: [
          { statement: softRemoveQuestionStatement({ db, id, expectedVersion, now }), expectRows: 1 },
          { statement: auditQuestion(context, { action: "question.remove", questionId: id, metadata: { mode: "removed", pool: question.pool } }) },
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
  const { db, now } = context;
  const { lessonId, expectedVersion, questionIds } = input;
  const lesson = await requireLiveQuizLesson(db, lessonId);
  if (lesson.version !== expectedVersion) throw versionConflictError(lesson.version);
  const live = await listLiveQuestionsOfLesson({ db, lessonId });
  if (!sameIds(live.map((question) => question.id), questionIds)) throw staleOrderError();

  try {
    await runBatch({
      db,
      steps: [
        { statement: updateLessonStatement({ db, id: lessonId, expectedVersion, changes: {}, now }), expectRows: 1 },
        ...questionIds.map((id, sortOrder) => ({ statement: setQuestionOrderStatement({ db, id, lessonId, sortOrder }), expectRows: 1 })),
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
  return getLessonQuiz({ db, lessonId });
}
