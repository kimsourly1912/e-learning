import type { LessonPageView, LessonStateView, MyLearningCourse, MyPoints } from "#shared/contracts/progress";
import type { DocumentTree } from "#shared/documents";
import { lessonHref } from "#shared/utils/lesson-pages";
import { lessonNeedsAccount } from "#server/features/courses";
import type { PlayerCourse, PlayerLessonContent, PlayerOutline, VisibleLessonRef } from "#server/features/courses";
import type { PointsSummary } from "#server/features/points";
import type { PlayerMode } from "./progress.rules";
import { continueLessonId, percentDone } from "./progress.rules";

// What leaves the server for the lesson player and My learning. Listed fields only: no user ids, no section ids, no
// files but the cover, nothing about questions or the exam, and no content for a visitor's locked lesson.

/** A visitor on a lesson that needs an account (a quiz, M16) gets no content, only the sign-up prompt. */
export function isLessonLocked(options: { mode: PlayerMode; type: "video" | "document" | "quiz" }) {
  return options.mode === "visitor" && lessonNeedsAccount(options.type);
}

export interface LessonPageParts {
  mode: PlayerMode;
  course: PlayerCourse;
  outline: PlayerOutline;
  lessonId: string;
  content: PlayerLessonContent;
  /** The document's render tree, read only when it isn't locked. */
  document: DocumentTree | null;
  completedIds: ReadonlySet<string>;
  positionSeconds: number;
}

export function toLessonPageView(parts: LessonPageParts): LessonPageView {
  const { mode, course, outline, lessonId, content, document, completedIds, positionSeconds } = parts;
  const flat = outline.sections.flatMap((section) => section.lessons);
  const index = flat.findIndex((lesson) => lesson.id === lessonId);
  const lesson = flat[index]!;
  const locked = isLessonLocked({ mode, type: lesson.type });
  const completedCount = flat.filter((item) => completedIds.has(item.id)).length;
  return {
    mode,
    // Only the owner's preview gets here with a taken-down course (M28); the author area says so, not the player.
    course: { id: course.id, title: course.title, status: course.status === "taken_down" ? "unpublished" : course.status, examEnabled: course.examEnabled },
    sections: outline.sections.map((section) => ({
      title: section.title,
      lessons: section.lessons.map((item) => ({
        id: item.id,
        type: item.type,
        title: item.title,
        durationSeconds: item.durationSeconds,
        needsAccount: lessonNeedsAccount(item.type),
        completed: completedIds.has(item.id),
        href: lessonHref({ courseId: course.id, coursePublished: course.status === "published", lesson: item }),
      })),
    })),
    lessonCount: flat.length,
    completedCount,
    percentDone: percentDone({ completed: completedCount, total: flat.length }),
    lesson: {
      id: lesson.id,
      type: lesson.type,
      title: lesson.title,
      durationSeconds: lesson.durationSeconds,
      locked,
      video: content.type === "video" ? content.video : null,
      document: content.type === "document" && !locked ? document : null,
      // The PDF needs an account (owner's decision, Dec 16): a visitor reads the document but gets no download.
      hasPdf: content.type === "document" && mode !== "visitor" && content.hasPdf,
      positionSeconds,
      completed: completedIds.has(lesson.id),
    },
    previousLessonId: flat[index - 1]?.id ?? null,
    nextLessonId: flat[index + 1]?.id ?? null,
  };
}

export interface LessonStateParts {
  mode: "learner" | "preview";
  outline: PlayerOutline;
  lessonId: string;
  completedIds: ReadonlySet<string>;
  positionSeconds: number;
  /** The lesson has a PDF (the caller is signed in, so they may download it). */
  hasPdf: boolean;
}

/** The signed-in caller's state of a lesson and its course, for a public lesson page after load. */
export function toLessonStateView(parts: LessonStateParts): LessonStateView {
  const { mode, outline, lessonId, completedIds, positionSeconds, hasPdf } = parts;
  const ids = outline.sections.flatMap((section) => section.lessons.map((lesson) => lesson.id));
  const completedLessonIds = ids.filter((id) => completedIds.has(id));
  return {
    mode,
    completed: completedIds.has(lessonId),
    positionSeconds,
    pdfAllowed: hasPdf,
    completedLessonIds,
    lessonCount: ids.length,
    completedCount: completedLessonIds.length,
    percentDone: percentDone({ completed: completedLessonIds.length, total: ids.length }),
  };
}

export interface MyLearningCourseParts {
  course: PlayerCourse;
  progress: { startedAt: number; lastActivityAt: number; lastLessonId: string | null; completedAt: number | null };
  /** Visible lessons in outline order. */
  lessons: readonly VisibleLessonRef[];
  completedIds: ReadonlySet<string>;
}

export function toMyLearningCourse(parts: MyLearningCourseParts): MyLearningCourse {
  const { course, progress, lessons, completedIds } = parts;
  const lessonIds = lessons.map((lesson) => lesson.id);
  const continueId = continueLessonId({ lessonIds, completedIds, lastLessonId: progress.lastLessonId });
  const continueLesson = lessons.find((lesson) => lesson.id === continueId);
  const completedCount = lessonIds.filter((id) => completedIds.has(id)).length;
  return {
    id: course.id,
    title: course.title,
    coverUrl: course.coverUrl,
    unpublished: course.status !== "published",
    lessonCount: lessonIds.length,
    completedCount,
    percentDone: percentDone({ completed: completedCount, total: lessonIds.length }),
    continueLessonId: continueId,
    // The lesson's own address, so no redirect hop.
    continueHref: continueLesson
      ? lessonHref({ courseId: course.id, coursePublished: course.status === "published", lesson: continueLesson })
      : null,
    startedAt: progress.startedAt,
    lastActivityAt: progress.lastActivityAt,
    completedAt: progress.completedAt,
  };
}

/** The learner's points on My learning. Badges keep only what the page shows. */
export function toMyPoints(parts: { summary: PointsSummary; emailVerified: boolean }): MyPoints {
  const { summary, emailVerified } = parts;
  return {
    emailVerified,
    totalPoints: summary.totalPoints,
    weekPoints: summary.weekPoints,
    currentStreak: summary.currentStreak,
    longestStreak: summary.longestStreak,
    badges: summary.badges.map((row) => ({ badge: row.badge, awardedAt: row.awardedAt, weekStart: row.weekStart })),
  };
}
