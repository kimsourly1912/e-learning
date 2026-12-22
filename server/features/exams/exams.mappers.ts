import * as v from "valibot";
import type { ExamQuestion, ExamTryResult } from "#shared/contracts/exam";
import { quizAnswerSchema } from "#shared/contracts/quiz";
import type { QuizAnswer } from "#shared/contracts/quiz";
import { parseCopiedQuestion } from "#server/features/courses";
import type { ExamTryRow } from "./exams.repository";
import type { SectionScore } from "./exams.rules";

// What leaves the server about the exam. Every field is listed: a question carries its position, prompt, lists and
// the learner's own saved answer, never a key; a closed try carries its score and section scores, never answers.

function savedAnswer(answerJson: string | null): QuizAnswer | null {
  if (answerJson === null) return null;
  const parsed = v.safeParse(quizAnswerSchema, JSON.parse(answerJson));
  return parsed.success ? parsed.output : null;
}

function items(list: readonly { id: string; text: string }[]) {
  return list.map((item) => ({ id: item.id, text: item.text }));
}

/** One question of an open try, from its copy, in the stored (shuffled at the start) order. */
export function toExamQuestion(row: { position: number; contentJson: string; answerJson: string | null }): ExamQuestion {
  const copy = parseCopiedQuestion(row.contentJson);
  const base = { position: row.position, prompt: copy.prompt, answer: savedAnswer(row.answerJson) };
  switch (copy.type) {
    case "single":
    case "multi":
      return { type: copy.type, ...base, choices: items(copy.choices) };
    case "true_false":
    case "fill_blank":
      return { type: copy.type, ...base };
    case "matching":
      return { type: "matching", ...base, left: items(copy.left), right: items(copy.right) };
    case "ordering":
      return { type: "ordering", ...base, items: items(copy.items) };
  }
}

const sectionScoresSchema = v.array(v.object({ sectionId: v.string(), correct: v.number(), total: v.number() }));

/** A closed try's stored section scores. */
export function parseSectionScores(json: string | null): SectionScore[] {
  return json === null ? [] : v.parse(sectionScoresSchema, JSON.parse(json));
}

interface ToExamTryResultOptions {
  row: ExamTryRow;
  titles: readonly { id: string; title: string }[];
}

/** A closed try's result, with section titles in outline order (a removed section keeps its title). */
export function toExamTryResult(options: ToExamTryResultOptions): ExamTryResult {
  const { row, titles } = options;
  if (row.status === "open" || row.closedAt === null || row.closedBy === null || row.correctCount === null || row.scorePercent === null) {
    throw new Error("toExamTryResult needs a closed try");
  }
  const scores = new Map(parseSectionScores(row.sectionScoresJson).map((score) => [score.sectionId, score]));
  const sections = titles.flatMap(({ id, title }) => {
    const score = scores.get(id);
    return score ? [{ title, correct: score.correct, total: score.total }] : [];
  });
  return {
    tryNumber: row.tryNumber,
    passed: row.status === "passed",
    scorePercent: row.scorePercent,
    correctCount: row.correctCount,
    questionCount: row.questionCount,
    closedBy: row.closedBy,
    closedAt: row.closedAt,
    sections,
  };
}
