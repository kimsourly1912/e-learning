import { os } from "#server/orpc/base";
import { getExam, saveExamAnswer, startExam, submitExam } from "./exams.service";

// The final exam (plan M10). Each procedure's policy is the one of the same name in server/auth/policies.ts, applied
// before input is validated. The actor and the time come from the server, never the input.

export const examProcedures = {
  get: os.exam.get.handler(async ({ context, input }) => getExam({ db: context.db, actor: context.actor, courseSlug: input.courseSlug, now: Date.now() })),
  start: os.exam.start.handler(async ({ context, input }) => startExam({ db: context.db, actor: context.actor, courseSlug: input.courseSlug, now: Date.now() })),
  saveAnswer: os.exam.saveAnswer.handler(async ({ context, input }) => saveExamAnswer({ db: context.db, actor: context.actor, input, now: Date.now() })),
  submit: os.exam.submit.handler(async ({ context, input }) => submitExam({ db: context.db, actor: context.actor, input, now: Date.now() })),
};
