import type { QuizAnswer, QuizQuestion } from "#shared/contracts/quiz";
import type { Db } from "#server/utils/db";
import { shuffled } from "#server/utils/random";
import { isAnswerCorrect } from "./grading.rules";
import { listQuizAnswerKeys } from "./quiz-grading.repository";
import { listLearnerQuizQuestions } from "./quiz.repository";
import { parseAnswerKey, parseQuestionContent } from "./questions.rules";

// The courses feature's side of lesson quizzes (plan M9), used by the progress feature through index.ts. Who may
// take a quiz is decided there; this file owns the questions: what a learner sees, and the grading, so an answer key
// never leaves this feature.

export interface QuizQuestionsOptions {
  db: Db;
  lessonId: string;
  /** Returns the items in a random order. Tests pass a fixed one. */
  shuffle?: <T>(items: readonly T[]) => T[];
}

/**
 * A quiz lesson's live questions for a learner, in quiz order. Choices, matching columns and ordering items are
 * shuffled on every read, so neither their order nor their (random or shuffled-position) ids say anything about the
 * answer or the order the author wrote them in. Listed fields only.
 */
export async function getQuizQuestions(options: QuizQuestionsOptions): Promise<QuizQuestion[]> {
  const { db, lessonId, shuffle = shuffled } = options;
  const rows = await listLearnerQuizQuestions({ db, lessonId });
  return rows.map((row) => {
    const base = { id: row.id, version: row.version, prompt: row.prompt };
    const content = parseQuestionContent({ type: row.type, contentJson: row.contentJson });
    const items = (list: readonly { id: string; text: string }[]) => shuffle(list.map((item) => ({ id: item.id, text: item.text })));
    switch (content.type) {
      case "single":
      case "multi":
        return { type: content.type, ...base, choices: items(content.choices) };
      case "true_false":
      case "fill_blank":
        return { type: content.type, ...base };
      case "matching":
        return { type: "matching", ...base, left: items(content.left), right: items(content.right) };
      case "ordering":
        return { type: "ordering", ...base, items: items(content.items) };
    }
  });
}

export interface SubmittedAnswer {
  questionId: string;
  /** The question's version when the learner read it. */
  version: number;
  answer: QuizAnswer | null;
}

export type QuizGrade =
  | { changed: true }
  | {
    changed: false;
    correctCount: number;
    questionCount: number;
    /** In quiz order: right or wrong, and the explanation. Never the correct answer. */
    results: { questionId: string; correct: boolean; explanation: string | null }[];
  };

/**
 * Grades a try against the quiz's live questions. `changed` when the answers don't cover exactly the live questions
 * at the versions read (a question was added, removed or edited since): editing a question makes new item ids
 * (decision 0021), so old answers can't be graded against it.
 */
export async function gradeQuizAnswers(options: { db: Db; lessonId: string; answers: readonly SubmittedAnswer[] }): Promise<QuizGrade> {
  const { db, lessonId, answers } = options;
  const keys = await listQuizAnswerKeys({ db, lessonId });
  const byId = new Map(answers.map((entry) => [entry.questionId, entry]));
  const sameQuiz = keys.length === answers.length
    && keys.every((row) => byId.get(row.id)?.version === row.version);
  if (!sameQuiz) return { changed: true };

  const results = keys.map((row) => ({
    questionId: row.id,
    correct: isAnswerCorrect({ key: parseAnswerKey({ type: row.type, answerKeyJson: row.answerKeyJson }), answer: byId.get(row.id)?.answer ?? null }),
    explanation: row.explanation,
  }));
  return { changed: false, correctCount: results.filter((result) => result.correct).length, questionCount: results.length, results };
}
