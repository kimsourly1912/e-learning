import type { MeSummaryView } from "#shared/contracts/me";
import type { AvatarId } from "#shared/profiles";
import type { ApplicationState } from "#shared/authors";
import type { CertificateClaimState } from "#shared/exams";
import type { LearnerExamStatus } from "#server/features/exams";
import type { MyCourseSummary } from "#server/features/progress";

// What leaves the server in the signed-in summary. Listed fields only: no user ids, no email. Course ids are the
// courses' addresses (decision 0054).

export interface MeSummaryParts {
  isAuthor: boolean;
  isAdmin: boolean;
  applicationsOpen: boolean;
  application: { state: ApplicationState; reapplyAt: number | null };
  profile: { nickname: string; avatarId: AvatarId } | null;
  learning: MyCourseSummary;
  /** Courses with the exam on. */
  examStatuses: ReadonlyMap<string, LearnerExamStatus>;
  /** Courses with the exam off (M21). */
  certificateStates: ReadonlyMap<string, { state: CertificateClaimState; certificateId: string | null }>;
  /** The asked-for course ids, for the answer's order. */
  courseIds: readonly string[];
  ownedCourseIds: string[];
}

export function toMeSummary(parts: MeSummaryParts): MeSummaryView {
  const { isAuthor, isAdmin, applicationsOpen, application, profile, learning, examStatuses, certificateStates, courseIds, ownedCourseIds } = parts;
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
        completedLessonIds: item.completedLessonIds,
        percentDone: view.percentDone,
        examEnabled: item.examEnabled,
        examStatus: item.examEnabled ? (examStatuses.get(item.courseId) ?? "locked") : null,
        certificate: item.examEnabled ? null : (certificateStates.get(item.courseId) ?? { state: "locked", certificateId: null }),
        continueLessonId: view.continueLessonId,
      },
    ];
  });
  const resume = learning.continueCourse;
  return {
    signedIn: true,
    isAuthor,
    isAdmin,
    applicationsOpen,
    applicationStatus: application.state,
    reapplyAt: application.reapplyAt,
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
    ownedCourseIds,
  };
}
