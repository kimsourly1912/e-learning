import type { AdminUserItem, AdminUserView } from "#shared/contracts/admin";
import type { AdminAccount } from "#server/auth/account-rows";

// What leaves the server about someone else's account. Only these two views, read by the admin alone, show an email.

export interface AdminUserItemParts {
  account: AdminAccount;
  nickname: string | null;
  publicName: string | null;
  courseCount: number;
}

export function toAdminUserItem(parts: AdminUserItemParts): AdminUserItem {
  const { account, nickname, publicName, courseCount } = parts;
  return {
    id: account.id,
    email: account.email,
    nickname,
    publicName,
    isAdmin: account.isAdmin,
    authorStatus: account.authorStatus,
    suspendedAt: account.suspendedAt,
    createdAt: account.createdAt,
    courseCount,
  };
}

export interface AdminUserViewParts extends AdminUserItemParts {
  applications: AdminUserView["applications"];
  openReports: AdminUserView["openReports"];
}

export function toAdminUserView(parts: AdminUserViewParts): AdminUserView {
  const { account, applications, openReports } = parts;
  return {
    ...toAdminUserItem(parts),
    suspendedReason: account.suspendedReason,
    authorRevokedReason: account.authorRevokedReason,
    applications: applications.map((row) => ({
      id: row.id, status: row.status, publicName: row.publicName, createdAt: row.createdAt, decidedAt: row.decidedAt, decisionReason: row.decisionReason,
    })),
    openReports: openReports.map((row) => ({
      nickname: row.nickname, reportCount: row.reportCount, firstReportedAt: row.firstReportedAt, lastReportedAt: row.lastReportedAt,
    })),
  };
}
