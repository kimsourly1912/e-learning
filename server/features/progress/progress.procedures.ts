import { os } from "#server/orpc/base";
import { carryOver, completeDocument, downloadDocument, getLessonState, getMyLearning, openLesson, recordHeartbeat } from "./progress.service";

// The lesson player and progress (plan M8). Each procedure's policy is the one of the same name in
// server/auth/policies.ts, applied before input is validated. The actor comes from the session, never the input.

export const learnProcedures = {
  openLesson: os.learn.openLesson.handler(async ({ context, input }) =>
    openLesson({ db: context.db, files: context.files, actor: context.actor, courseSlug: input.courseSlug, lessonId: input.lessonId, now: Date.now() })),
  myLearning: os.learn.myLearning.handler(async ({ context }) => getMyLearning({ db: context.db, actor: context.actor, now: Date.now() })),
  lessonState: os.learn.lessonState.handler(async ({ context, input }) =>
    getLessonState({ db: context.db, actor: context.actor, courseSlug: input.courseSlug, lessonSlug: input.lessonSlug, now: Date.now() })),
};

export const progressProcedures = {
  heartbeat: os.progress.heartbeat.handler(async ({ context, input }) =>
    recordHeartbeat({ db: context.db, actor: context.actor, input, now: Date.now() })),
  completeDocument: os.progress.completeDocument.handler(async ({ context, input }) =>
    completeDocument({ db: context.db, actor: context.actor, lessonId: input.lessonId, now: Date.now() })),
  carryover: os.progress.carryover.handler(async ({ context, input }) =>
    carryOver({ db: context.db, actor: context.actor, input, now: Date.now() })),
};

export const documentProcedures = {
  download: os.document.download.handler(async ({ context, input }) =>
    downloadDocument({ db: context.db, actor: context.actor, files: context.files, courseSlug: input.courseSlug, lessonId: input.lessonId })),
};
