import * as v from "valibot";
import { quizAnswerSchema } from "#shared/contracts/quiz";
import { QUESTION_TYPES } from "#shared/questions";
import type { Db } from "#server/utils/db";
import { shuffled } from "#server/utils/random";
import { listExamPoolForDraw } from "./exam-pool.repository";
import { isAnswerCorrect } from "./grading.rules";
import { parseAnswerKey, parseQuestionContent } from "./questions.rules";
import type { QuestionContent } from "./questions.rules";

// The courses feature's side of the final exam (plan M10), used by the exams feature through index.ts. It owns the
// pool and the question formats: it draws a try's questions and copies them, and it grades the copies. The exams
// feature stores the copies and decides who may take the exam; it never parses an answer key itself.

/** One drawn question, copied for an exam try. The two JSON strings are stored as they are. */
export interface ExamQuestionCopy {
  questionId: string;
  sectionId: string;
  /** The type, the prompt and the learner-safe content with every list already shuffled (agreed). */
  contentJson: string;
  /** The question's answer key at the time of the draw. */
  answerKeyJson: string;
}

export interface DrawExamQuestionsOptions {
  db: Db;
  courseId: string;
  count: number;
  /** Returns the items in a random order. Tests pass a fixed one. */
  shuffle?: <T>(items: readonly T[]) => T[];
}

/**
 * Picks `count` random live pool questions and copies each with its choices, matching columns and ordering items
 * shuffled, so the try shows the same order on every reload (agreed: fixed at the start, choices shuffled). Null when
 * the pool holds fewer than `count` (publishing and the pool guards keep that from happening to a published course).
 */
export async function drawExamQuestions(options: DrawExamQuestionsOptions): Promise<ExamQuestionCopy[] | null> {
  const { db, courseId, count, shuffle = shuffled } = options;
  const pool = await listExamPoolForDraw({ db, courseId });
  if (pool.length < count) return null;
  return shuffle(pool).slice(0, count).map((row) => {
    const content = parseQuestionContent({ type: row.type, contentJson: row.contentJson });
    // Parsing the key here makes a broken row fail the start (500), not the grading at the end of the try.
    parseAnswerKey({ type: row.type, answerKeyJson: row.answerKeyJson });
    if (row.sectionId === null) throw new Error("an exam question without a section");
    return {
      questionId: row.id,
      sectionId: row.sectionId,
      contentJson: JSON.stringify({ prompt: row.prompt, ...shuffleContent({ content, shuffle }) }),
      answerKeyJson: row.answerKeyJson,
    };
  });
}

interface ShuffleContentOptions {
  content: QuestionContent;
  shuffle: <T>(items: readonly T[]) => T[];
}

function shuffleContent(options: ShuffleContentOptions): QuestionContent {
  const { content, shuffle } = options;
  switch (content.type) {
    case "single":
    case "multi":
      return { type: content.type, choices: shuffle(content.choices) };
    case "true_false":
    case "fill_blank":
      return { type: content.type };
    case "matching":
      return { type: "matching", left: shuffle(content.left), right: shuffle(content.right) };
    case "ordering":
      return { type: "ordering", items: shuffle(content.items) };
  }
}

export type CopiedQuestion = QuestionContent & { prompt: string };

const copiedHead = v.object({ type: v.picklist(QUESTION_TYPES), prompt: v.string() });

/** Reads a copied question's content: its type, prompt and lists, in the stored (shuffled) order. Never a key. */
export function parseCopiedQuestion(contentJson: string): CopiedQuestion {
  const { type, prompt } = v.parse(copiedHead, JSON.parse(contentJson));
  return { ...parseQuestionContent({ type, contentJson }), prompt };
}

/** One copied question of a try with the learner's latest saved answer (JSON, or null for a blank). */
export interface CopiedAnswer {
  contentJson: string;
  answerKeyJson: string;
  answerJson: string | null;
}

/**
 * Grades a try's copies: right or wrong per question, in the order given. Each question is all or nothing, a blank is
 * wrong, and a saved answer that doesn't parse (it can't, the contract checked it) is wrong too. Uses the copied key,
 * so an edit to the question since the start changes nothing.
 */
export function gradeCopiedAnswers(rows: readonly CopiedAnswer[]): boolean[] {
  return rows.map((row) => {
    const { type } = v.parse(copiedHead, JSON.parse(row.contentJson));
    const key = parseAnswerKey({ type, answerKeyJson: row.answerKeyJson });
    if (row.answerJson === null) return false;
    const answer = v.safeParse(quizAnswerSchema, JSON.parse(row.answerJson));
    return answer.success && isAnswerCorrect({ key, answer: answer.output });
  });
}
