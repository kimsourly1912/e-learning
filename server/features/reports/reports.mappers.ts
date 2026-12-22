import type { OpenReport } from "#shared/contracts/report";
import type { BoardProfile } from "#server/features/profiles";

// What leaves the server for the author's review queue: the reported nickname, counts and times. No user ids and no
// reporter: the author decides on the nickname, not on who reported it.

export interface OpenReportGroup {
  reportId: string | null;
  reportedUserId: string;
  nickname: string;
  reportCount: number;
  firstReportedAt: number | null;
  lastReportedAt: number | null;
}

interface ToOpenReportsOptions {
  groups: readonly OpenReportGroup[];
  profiles: ReadonlyMap<string, BoardProfile>;
}

export function toOpenReports(options: ToOpenReportsOptions): OpenReport[] {
  const { groups, profiles } = options;
  return groups.flatMap((group) => {
    if (group.reportId === null || group.firstReportedAt === null || group.lastReportedAt === null) return [];
    return [{
      reportId: group.reportId,
      nickname: group.nickname,
      stillInUse: profiles.get(group.reportedUserId)?.nickname === group.nickname,
      reportCount: group.reportCount,
      firstReportedAt: group.firstReportedAt,
      lastReportedAt: group.lastReportedAt,
    }];
  });
}
