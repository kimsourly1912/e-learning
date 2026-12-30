import { accountProcedures } from "#server/features/accounts/accounts.procedures";
import { adminAuthorStatusProcedures, adminUserProcedures } from "#server/features/accounts/admin-users.procedures";
import { apiKeyProcedures } from "#server/features/api-keys/api-keys.procedures";
import { adminAuditProcedures } from "#server/features/audit/audit.procedures";
import { adminProcedures, authorApplicationProcedures, authorProfileProcedures } from "#server/features/authors/authors.procedures";
import { adminCategoryProcedures, adminCourseProcedures } from "#server/features/courses/admin-courses.procedures";
import {
  catalogProcedures,
  categoryProcedures,
  courseProcedures,
  courseUpdateProcedures,
  lessonProcedures,
  questionProcedures,
  sectionProcedures,
} from "#server/features/courses/courses.procedures";
import { adminCertificateProcedures, certificateProcedures } from "#server/features/certificates/certificates.procedures";
import { certificateClaimProcedure } from "#server/features/exams/certificate-claim.procedures";
import { deviceGrantProcedures } from "#server/features/device-grants/device-grants.procedures";
import { examProcedures } from "#server/features/exams/exams.procedures";
import { healthProcedures } from "#server/features/health/health.procedures";
import { leaderboardProcedures } from "#server/features/leaderboard/leaderboard.procedures";
import { meProcedures } from "#server/features/me/me.procedures";
import { profileProcedures } from "#server/features/profiles/profiles.procedures";
import { documentProcedures, learnProcedures, progressProcedures } from "#server/features/progress/progress.procedures";
import { quizProcedures } from "#server/features/progress/quiz.procedures";
import { adminCourseReportProcedures, courseReportProcedures, reportProcedures } from "#server/features/reports/reports.procedures";
import { adminStatsProcedures, statsProcedures } from "#server/features/stats/stats.procedures";
import { os } from "./base";

/** Every procedure, one entry per feature. The type check fails if a contract procedure is missing. */
export const router = os.router({
  account: accountProcedures,
  // The admin's calls live with the feature they act on (M28).
  admin: {
    ...adminProcedures,
    author: { ...adminProcedures.author, ...adminAuthorStatusProcedures },
    audit: adminAuditProcedures,
    certificate: adminCertificateProcedures,
    course: adminCourseProcedures,
    category: adminCategoryProcedures,
    courseReport: adminCourseReportProcedures,
    stats: adminStatsProcedures,
    user: adminUserProcedures,
  },
  apiKey: apiKeyProcedures,
  authorApplication: authorApplicationProcedures,
  authorProfile: authorProfileProcedures,
  catalog: catalogProcedures,
  category: categoryProcedures,
  // certificate.claim (M21) is served by the exams feature, which finishes a course (certificate-claim.service.ts).
  certificate: { ...certificateProcedures, claim: certificateClaimProcedure },
  course: courseProcedures,
  courseReport: courseReportProcedures,
  courseUpdate: courseUpdateProcedures,
  deviceGrant: deviceGrantProcedures,
  document: documentProcedures,
  exam: examProcedures,
  health: healthProcedures,
  leaderboard: leaderboardProcedures,
  learn: learnProcedures,
  lesson: lessonProcedures,
  me: meProcedures,
  profile: profileProcedures,
  progress: progressProcedures,
  question: questionProcedures,
  quiz: quizProcedures,
  report: reportProcedures,
  section: sectionProcedures,
  stats: statsProcedures,
});
