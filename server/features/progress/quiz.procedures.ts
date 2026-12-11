import { os } from "#server/orpc/base";
import { getQuiz, submitQuiz } from "./quiz.service";

// Lesson quizzes (plan M9). Each procedure's policy is the one of the same name in server/auth/policies.ts, applied
// before input is validated. The actor comes from the session, never the input.

export const quizProcedures = {
  get: os.quiz.get.handler(async ({ context, input }) => getQuiz({ db: context.db, actor: context.actor, lessonId: input.lessonId })),
  submit: os.quiz.submit.handler(async ({ context, input }) => submitQuiz({ db: context.db, actor: context.actor, input, now: Date.now() })),
};
