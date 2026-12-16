import type { MeSummaryView } from "#shared/contracts/me";
import type { AvatarId } from "#shared/profiles";
import type { LearnerExamStatus } from "#server/features/exams";
import type { MyCourseSummary } from "#server/features/progress";

// What leaves the server in the signed-in summary. Listed fields only: no user ids, no course ids, no email.

export interface MeSummaryParts {
  isAuthor: boolean;
  profile: { nickname: string; avatarId: AvatarId } | null;
  learning: MyCourseSummary;
  examStatuses: ReadonlyMap<string, LearnerExamStatus>;
  /** The asked-for slugs, for the answer's order. */
  courseSlugs: readonly string[];
}

export function toMeSummary(parts: MeSummaryParts): MeSummaryView {
  const { isAuthor, profile, learning, examStatuses, courseSlugs } = parts;
  const bySlug = new Map(learning.courses.map((item) => [item.view.slug, item]));
  const courses = [...new Set(courseSlugs)].flatMap((slug) => {
    const item = bySlug.get(slug);
    if (!item) return [];
    const { view } = item;
    return [
      {
        slug: view.slug,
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
            slug: resume.slug,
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
