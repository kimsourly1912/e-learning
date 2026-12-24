import type { QuizResult, QuizSubmitInput, QuizView } from "#shared/contracts/quiz";
import { QUIZ_PASS_PERCENT } from "#shared/quizzes";
import type { Actor } from "#server/auth/actor";
import { requireUserId } from "#server/auth/actor";
import { findPlayerLessons, getQuizQuestions, gradeQuizAnswers, lessonNotFoundError, quizScore } from "#server/features/courses";
import { pointAwardSteps } from "#server/features/points";
import type { BatchStep } from "#server/utils/batch";
import { runBatch } from "#server/utils/batch";
import type { Db } from "#server/utils/db";
import { newId } from "#server/utils/ids";
import { quizChangedError } from "./progress.errors";
import { completeLessonStatement, courseWorkStatement, findCourseProgress, findLessonProgress } from "./progress.repository";
import { mayRecordProgress } from "./progress.rules";
import { savingLearnerId } from "./progress.service";
import { insertQuizAttemptStatement } from "./quiz.repository";

// Lesson quizzes (plan M9): unlimited tries, no time limit, graded on the server, 70% to pass, each question all or
// nothing. The first pass completes the lesson and pays 20 points (quiz_first_pass) in the same batch as the try.
// The user id always comes from the session actor. A course owner's preview is graded and saves nothing.

/**
 * A visible quiz lesson the caller may take: the course's owner previews it; anyone else needs a published
 * course, or an unpublished one they started. Anything else is 404 LESSON_NOT_FOUND, so nothing tells more. Returns
 * the learner whose tries are saved, or null for the preview.
 */
async function requireQuizLesson(options: { db: Db; actor: Actor; lessonId: string }) {
  const { db, actor, lessonId } = options;
  const userId = requireUserId(actor);
  const [lesson] = await findPlayerLessons({ db, ids: [lessonId] });
  if (!lesson || lesson.type !== "quiz") throw lessonNotFoundError();
  const learnerId = savingLearnerId({ actor, courseOwnerId: lesson.courseOwnerId });
  if (learnerId === null) return { lesson, learnerId };
  const started = (await findCourseProgress({ db, userId, courseId: lesson.courseId })) !== undefined;
  if (!mayRecordProgress({ courseStatus: lesson.courseStatus, started })) throw lessonNotFoundError();
  return { lesson, learnerId };
}

export interface GetQuizOptions {
  db: Db;
  actor: Actor;
  lessonId: string;
}

/** The quiz's questions with choices shuffled, built from content_json only, and whether this learner passed it. */
export async function getQuiz(options: GetQuizOptions): Promise<QuizView> {
  const { db, actor, lessonId } = options;
  const { learnerId } = await requireQuizLesson({ db, actor, lessonId });
  const [questions, row] = await Promise.all([
    getQuizQuestions({ db, lessonId }),
    learnerId ? findLessonProgress({ db, userId: learnerId, lessonId }) : undefined,
  ]);
  return { lessonId, questions, completed: row?.completedAt != null };
}

export interface SubmitQuizOptions {
  db: Db;
  actor: Actor;
  input: QuizSubmitInput;
  now: number;
}

/**
 * Grades one try and saves it. On the first pass the same batch completes the lesson ('quiz') and pays 20 points.
 * A later pass, a retry or a double submit saves its try and pays nothing: the completion's WHERE keeps the first
 * one, and the points ledger key (user, quiz_first_pass, lesson) refuses a second payment (decision 0024), so two
 * passing submits racing each other pay once. 409 QUIZ_CHANGED when the quiz was edited since it was read.
 */
export async function submitQuiz(options: SubmitQuizOptions): Promise<QuizResult> {
  const { db, actor, input, now } = options;
  const { lessonId, answers } = input;
  const { lesson, learnerId } = await requireQuizLesson({ db, actor, lessonId });
  const grade = await gradeQuizAnswers({ db, lessonId, answers });
  if (grade.changed) throw quizChangedError();
  const { correctCount, questionCount, results } = grade;
  const { scorePercent, passed } = quizScore({ correctCount, questionCount, passPercent: QUIZ_PASS_PERCENT });
  const outcome = { passed, scorePercent, correctCount, questionCount, results };
  if (learnerId === null) return { ...outcome, completed: false, saved: false };

  const row = await findLessonProgress({ db, userId: learnerId, lessonId });
  const alreadyDone = row?.completedAt != null;
  const courseId = lesson.courseId;
  const steps: BatchStep[] = [
    // Starts the course if needed (lesson_progress and the attempt need it); "Continue" stays in a started course.
    { statement: courseWorkStatement({ db, userId: learnerId, courseId, lessonId, now }) },
    {
      statement: insertQuizAttemptStatement({
        db,
        id: newId(),
        userId: learnerId,
        courseId,
        lessonId,
        answersJson: JSON.stringify(answers),
        correctCount,
        questionCount,
        scorePercent,
        passed,
        now,
      }),
    },
  ];
  if (passed && !alreadyDone) {
    steps.push(
      { statement: completeLessonStatement({ db, userId: learnerId, courseId, lessonId, via: "quiz", now }) },
      ...pointAwardSteps({ db, actor, courseOwnerId: lesson.courseOwnerId, reason: "quiz_first_pass", itemKey: lessonId, now }),
    );
  }
  await runBatch({ db, steps });
  return { ...outcome, completed: alreadyDone || passed, saved: true };
}
