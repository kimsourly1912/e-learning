import type { AdminStatsView } from "#shared/contracts/admin";
import { countAccounts } from "#server/auth/account-rows";
import { countPendingApplications } from "#server/features/authors";
import { countCertificates } from "#server/features/certificates";
import { countCoursesByStatus } from "#server/features/courses";
import { countLearners } from "#server/features/progress";
import { countOpenCourseReports, countOpenNicknameReports } from "#server/features/reports";
import type { Db } from "#server/utils/db";

/** The whole site in counts, for the admin (M28, decision 0078). Each comes from the feature that owns the rows. */
export async function getAdminStats(options: { db: Db }): Promise<AdminStatsView> {
  const { db } = options;
  const [accounts, courses, learners, certificates, pendingApplications, openNicknameReports, openCourseReports] = await Promise.all([
    countAccounts(db),
    countCoursesByStatus(db),
    countLearners(db),
    countCertificates(db),
    countPendingApplications(db),
    countOpenNicknameReports(db),
    countOpenCourseReports(db),
  ]);
  return { accounts, courses, learners, certificates, pendingApplications, openNicknameReports, openCourseReports };
}
