import type { QuizView } from "#shared/contracts/quiz";
import type { QuizDraft } from "./quiz-answers";

// A quiz being answered, with its choice order, kept while the learner looks at another lesson (same document, no page
// load: decision 0083). In memory only, never in storage. Cleared after a sent try, when the quiz changed, and when the
// account changes (app/plugins/quiz-memory.client.ts).

export interface KeptQuiz {
  quiz: QuizView;
  draft: QuizDraft;
}

export function useKeptQuizzes() {
  return useState<Record<string, KeptQuiz | undefined>>("learn:kept-quizzes", () => ({}));
}

export function clearKeptQuizzes() {
  useKeptQuizzes().value = {};
}
