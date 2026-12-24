import * as v from "valibot";
import { idSchema, LESSON_TYPES } from "#shared/courses";
import { documentTreeSchema } from "#shared/documents";
import { BADGE_IDS } from "#shared/points";
import { COURSE_STATUSES } from "./course";
import { contractBase } from "./base";
import { lessonVideoSchema } from "./lesson";

// The lesson player and progress (plan M8). Every learner value (user id, credited position, completion, points)
// is decided on the server from the session; the browser only says which lesson and where its player is.

export const PLAYER_MODES = ["visitor", "learner", "preview"] as const;
export type PlayerMode = (typeof PLAYER_MODES)[number];

/** At most this many lessons per carryover call; the browser sends a longer list in pieces. */
export const CARRYOVER_MAX_LESSONS = 50;

export const playerLessonSummarySchema = v.object({
  id: v.string(),
  type: v.picklist(LESSON_TYPES),
  title: v.string(),
  durationSeconds: v.number(),
  /** Only quizzes need an account (M16); videos and documents are open to visitors. */
  needsAccount: v.boolean(),
  /** Done by this learner (always false for visitors and the author's preview). */
  completed: v.boolean(),
  /**
   * Where a link to it goes (shared/utils/lesson-pages.ts lessonHref). A move from one lesson to another is
   * client-side, whichever address each has: all lesson pages share one CSP (decision 0083).
   */
  href: v.string(),
});

export const playerSectionSchema = v.object({
  title: v.string(),
  lessons: v.array(playerLessonSummarySchema),
});

export const playerLessonSchema = v.object({
  id: v.string(),
  type: v.picklist(LESSON_TYPES),
  title: v.string(),
  durationSeconds: v.number(),
  /** A visitor on a quiz: no content is sent, only the sign-up prompt. */
  locked: v.boolean(),
  video: v.nullable(lessonVideoSchema),
  /** A document lesson's render tree (decision 0046, shared/documents/index.ts DocumentTree), else null. Visitors get it too (M16). */
  document: v.nullable(documentTreeSchema),
  /** The lesson has a PDF and the caller may download it (signed in). Always false for a visitor. */
  hasPdf: v.boolean(),
  /** Highest video position the server credited, to resume from. */
  positionSeconds: v.number(),
  completed: v.boolean(),
});

/** One lesson page: the course outline with ticks, percent done and the lesson itself. */
export const lessonPageViewSchema = v.object({
  mode: v.picklist(PLAYER_MODES),
  course: v.object({
    id: v.string(),
    title: v.string(),
    status: v.picklist(COURSE_STATUSES),
    /** The exam switch (M21): the outline ends with "Final exam" when on, "Certificate" when off. */
    examEnabled: v.boolean(),
  }),
  sections: v.array(playerSectionSchema),
  lessonCount: v.number(),
  completedCount: v.number(),
  percentDone: v.number(),
  lesson: playerLessonSchema,
  previousLessonId: v.nullable(v.string()),
  nextLessonId: v.nullable(v.string()),
});

export const openLessonInputSchema = v.strictObject({ courseId: idSchema, lessonId: idSchema });

export const lessonStateInputSchema = v.strictObject({ courseId: idSchema, lessonId: idSchema });

/** The signed-in caller's state of one lesson, read by the public lesson page after load (M16). */
export const lessonStateViewSchema = v.object({
  /** learner: progress is saved; preview: the author, nothing is saved (no Mark as complete). */
  mode: v.picklist(["learner", "preview"]),
  completed: v.boolean(),
  /** Highest video position the server credited, to resume from (0 in the owner's preview and for other types). */
  positionSeconds: v.number(),
  /** The lesson has a PDF and this caller may download it (document.download). */
  pdfAllowed: v.boolean(),
  /** Done lessons of the course, for the outline's ticks. */
  completedLessonIds: v.array(v.string()),
  lessonCount: v.number(),
  completedCount: v.number(),
  percentDone: v.number(),
});

export const myLearningCourseSchema = v.object({
  id: v.string(),
  title: v.string(),
  coverUrl: v.nullable(v.string()),
  /** The course was unpublished after this learner started it: still open to them, gone from the catalog. */
  unpublished: v.boolean(),
  lessonCount: v.number(),
  completedCount: v.number(),
  percentDone: v.number(),
  /** Where "Continue" goes; null when the course has no lessons now. */
  continueLessonId: v.nullable(v.string()),
  /** That lesson's address: a reading's public page, else the player. Null with continueLessonId. */
  continueHref: v.nullable(v.string()),
  startedAt: v.number(),
  lastActivityAt: v.number(),
  /** Set when the final exam was passed (M10). */
  completedAt: v.nullable(v.number()),
});

export const myPointsSchema = v.object({
  /** False until the learner verifies their email: nothing is paid before, and verifying pays what was earned. */
  emailVerified: v.boolean(),
  totalPoints: v.number(),
  /** This Cambodia week's points (the weekly board's score). */
  weekPoints: v.number(),
  /** Days in a row with a learning action, as of today: 0 once a day was missed. */
  currentStreak: v.number(),
  longestStreak: v.number(),
  /** Oldest first. weekStart is the week of a weekly_top_10 badge, else null. */
  badges: v.array(v.object({ badge: v.picklist(BADGE_IDS), awardedAt: v.number(), weekStart: v.nullable(v.string()) })),
});

export const myLearningViewSchema = v.object({
  inProgress: v.array(myLearningCourseSchema),
  finished: v.array(myLearningCourseSchema),
  /** Null for the author's account, which never earns points (spec "Points and fair play"). */
  points: v.nullable(myPointsSchema),
});

export const heartbeatInputSchema = v.strictObject({
  lessonId: idSchema,
  /** The player's current position in whole seconds, as the browser reports it. Never trusted beyond real time. */
  positionSeconds: v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(86_400)),
});

export const heartbeatViewSchema = v.object({
  /** The position the server credited (never more than real time allows). */
  positionSeconds: v.number(),
  completed: v.boolean(),
  /** False in the author's preview: nothing is saved. */
  saved: v.boolean(),
});

export const lessonInputSchema = v.strictObject({ lessonId: idSchema });

export const completeDocumentViewSchema = v.object({ completed: v.boolean(), saved: v.boolean() });

export const carryoverInputSchema = v.strictObject({
  lessonIds: v.pipe(v.array(idSchema), v.maxLength(CARRYOVER_MAX_LESSONS)),
});

export const carryoverViewSchema = v.object({
  /** Video lessons now marked done that weren't before (lessons that aren't videos, or can't be opened, are skipped). */
  carriedOver: v.number(),
});

export const documentDownloadInputSchema = v.strictObject({ courseId: idSchema, lessonId: idSchema });

export type LessonPageView = v.InferOutput<typeof lessonPageViewSchema>;
export type LessonStateView = v.InferOutput<typeof lessonStateViewSchema>;
export type PlayerSection = v.InferOutput<typeof playerSectionSchema>;
export type PlayerLessonSummary = v.InferOutput<typeof playerLessonSummarySchema>;
export type MyLearningView = v.InferOutput<typeof myLearningViewSchema>;
export type MyPoints = v.InferOutput<typeof myPointsSchema>;
export type MyLearningCourse = v.InferOutput<typeof myLearningCourseSchema>;
export type HeartbeatInput = v.InferOutput<typeof heartbeatInputSchema>;
export type HeartbeatView = v.InferOutput<typeof heartbeatViewSchema>;
export type CarryoverInput = v.InferOutput<typeof carryoverInputSchema>;

export const learnContract = {
  /**
   * Anyone: a lesson page. Visitors get the outline, videos and documents (M16; no PDF); quizzes come back locked. A signed-in
   * learner also starts the course (no enroll step) and records where they are. The author previews any course and
   * nothing is saved. 404 COURSE_NOT_FOUND for a draft or an unpublished course the caller didn't start, 404
   * LESSON_NOT_FOUND for a removed or hidden lesson.
   */
  openLesson: contractBase.meta({ policy: "learn.openLesson" }).input(openLessonInputSchema).output(lessonPageViewSchema),
  /**
   * Signed in: the caller's state of a lesson, for the public lesson page after load (M16). A learner's call is a
   * lesson open: it starts the course and updates "Continue", like openLesson. POST (it writes). 404 COURSE_NOT_FOUND
   * for a course the caller may not open, 404 LESSON_NOT_FOUND for an id that isn't a visible lesson of it.
   */
  lessonState: contractBase.meta({ policy: "learn.lessonState" }).input(lessonStateInputSchema).output(lessonStateViewSchema),
  /** Signed in: the learner's courses in progress and finished. */
  myLearning: contractBase.meta({ policy: "learn.myLearning" }).output(myLearningViewSchema),
};

export const progressContract = {
  /** Signed in: the video player's position every 15 to 30 seconds. At 90% the lesson is done and pays 5 points once. */
  heartbeat: contractBase.meta({ policy: "progress.heartbeat" }).input(heartbeatInputSchema).output(heartbeatViewSchema),
  /** Signed in: "Mark as complete" on a document lesson. Pays 5 points once. */
  completeDocument: contractBase
    .meta({ policy: "progress.completeDocument" })
    .input(lessonInputSchema)
    .output(completeDocumentViewSchema),
  /** Signed in: videos watched as a visitor, from the browser, marked done. Pays nothing. */
  carryover: contractBase.meta({ policy: "progress.carryover" }).input(carryoverInputSchema).output(carryoverViewSchema),
};

export const documentContract = {
  /** Signed in: a document lesson's PDF, streamed through the Worker after the access check. Never a public link. */
  download: contractBase.meta({ policy: "document.download" }).input(documentDownloadInputSchema).output(v.file()),
};
