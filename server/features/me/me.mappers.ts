import type { MeSummaryView } from "#shared/contracts/me";
import type { AvatarId } from "#shared/profiles";
import type { LearnerExamStatus } from "#server/features/exams";
import type { MyCourseSummary } from "#server/features/progress";

// What leaves the server in the signed-in summary. Listed fields only: no user ids, no email. Course ids are the
// courses' addresses (decision 0054).

export interface MeSummaryParts {
  isAuthor: boolean;
  profile: { nickname: string; avatarId: AvatarId } | null;
  learning: MyCourseSummary;
  examStatuses: ReadonlyMap<string, LearnerExamStatus>;
  /** The asked-for course ids, for the answer's order. */
  courseIds: readonly string[];
}

export function toMeSummary(parts: MeSummaryParts): MeSummaryView {
  const { isAuthor, profile, learning, examStatuses, courseIds } = parts;
  const byId = new Map(learning.courses.map((item) => [item.view.id, item]));
  const courses = [...new Set(courseIds)].flatMap((courseId) => {
    const item = byId.get(courseId);
    if (!item) return [];
    const { view } = item;
    return [
      {
        courseId: view.id,
        lessonCount: view.lessonCount,
        completedCount: view.completedCount,
        percentDone: view.percentDone,
        examStatus: examStatuses.get(item.courseId) ?? "locked",
        continueLessonId: view.continueLessonId,
      },
    ];
  });
  const resume = learning.continueCourse;
  return {
    signedIn: true,
    isAuthor,
    profile: profile ? { nickname: profile.nickname, avatarId: profile.avatarId } : null,
    points: learning.points ? { totalPoints: learning.points.totalPoints, currentStreak: learning.points.currentStreak } : null,
    continueLearning:
      resume && resume.continueLessonId !== null && resume.continueHref !== null
        ? {
            courseId: resume.id,
            title: resume.title,
            coverUrl: resume.coverUrl,
            lessonId: resume.continueLessonId,
            href: resume.continueHref,
            percentDone: resume.percentDone,
          }
        : null,
    courses,
  };
}
