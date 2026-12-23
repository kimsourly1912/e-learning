import type { OpenReportsView, ReportCreateInput, ReportResolveInput, ReportResolveResult } from "#shared/contracts/report";
import type { Actor } from "#server/auth/actor";
import { requireUserId } from "#server/auth/actor";
import { auditEventStatement } from "#server/features/audit";
import {
  findLearnerByNickname,
  getBoardProfiles,
  isNicknameTaken,
  NICKNAME_RESET_TRIES,
  nicknameResetStatement,
  resetNickname,
} from "#server/features/profiles";
import type { BatchStep } from "#server/utils/batch";
import { isBatchGuardError, runBatch } from "#server/utils/batch";
import type { Db } from "#server/utils/db";
import { isUniqueViolation } from "#server/utils/db-errors";
import { newId } from "#server/utils/ids";
import {
  alreadyReportedError,
  nicknameChangedError,
  nicknameNotFoundError,
  reportNotFoundError,
  reportResolvedError,
  reportSelfError,
} from "./reports.errors";
import { toOpenReports } from "./reports.mappers";
import {
  countResolvedTogether,
  findReport,
  insertReportStatement,
  listOpenReportGroups,
  listOpenReportGroupsOf,
  resolveReportGroupStatement,
  resolveReportStatement,
} from "./reports.repository";

// Nickname reports (plan M12; spec "Leaderboard"). A verified learner flags a nickname shown on the board; the author
// dismisses it or resets the nickname to a starting one. One decision closes every open report of that learner's
// nickname (owner's decision, Dec 12, 2026). The reporter comes from the session; the learner is found by nickname.

/** The open reports against one learner, for the admin who looks at their account (M28). Never who reported them. */
export async function listOpenReportsAgainst(options: { db: Db; userId: string }) {
  const rows = await listOpenReportGroupsOf(options);
  // min and max of a group are never null; the driver's type doesn't know that.
  return rows.map((row) => ({ ...row, firstReportedAt: row.firstReportedAt ?? 0, lastReportedAt: row.lastReportedAt ?? 0 }));
}

/** The review queue shows at most this many groups, oldest first. */
const QUEUE_LIMIT = 100;

export interface CreateReportOptions {
  db: Db;
  actor: Actor;
  input: ReportCreateInput;
  now: number;
}

/** Flags a nickname. The table refuses a second report of the same nickname by the same learner, and a self-report. */
export async function createReport(options: CreateReportOptions) {
  const { db, actor, input, now } = options;
  const reporterUserId = requireUserId(actor);
  const target = await findLearnerByNickname({ db, nickname: input.nickname });
  if (!target) throw nicknameNotFoundError();
  if (target.userId === reporterUserId) throw reportSelfError();
  try {
    await runBatch({
      db,
      steps: [{
        statement: insertReportStatement({ db, id: newId(), reporterUserId, reportedUserId: target.userId, nickname: target.nickname, now }),
      }],
    });
  } catch (error) {
    if (isUniqueViolation({ error, indexName: "nickname_reports." })) throw alreadyReportedError();
    throw error;
  }
  return { reported: true as const };
}

/** The author's review queue: open reports grouped by learner and nickname. */
export async function listOpenReports(options: { db: Db }): Promise<OpenReportsView> {
  const { db } = options;
  const groups = await listOpenReportGroups({ db, limit: QUEUE_LIMIT });
  const profiles = await getBoardProfiles({ db, userIds: [...new Set(groups.map((group) => group.reportedUserId))] });
  return { reports: toOpenReports({ groups, profiles }) };
}

export interface ResolveReportOptions {
  db: Db;
  /** The author, from the session. */
  actorId: string;
  requestId: string | null;
  input: ReportResolveInput;
  now: number;
}

/**
 * The author's decision on a report, for every open report of the same learner's nickname, in one batch: the report
 * (guarded: still open), the others, on a reset the nickname (guarded: the learner still holds it), and an audit event.
 * A reset picks a new starting nickname and tries another if it was taken meanwhile.
 */
export async function resolveReport(options: ResolveReportOptions): Promise<ReportResolveResult> {
  const { db, actorId, requestId, input, now } = options;
  const found = await findReport({ db, id: input.reportId });
  if (!found) throw reportNotFoundError();
  const report = found;
  if (report.status !== "open") throw reportResolvedError();
  const status = input.action === "reset" ? "actioned" : "dismissed";
  const group = { db, reportedUserId: report.reportedUserId, nickname: report.nickname, status, now } as const;

  function steps(newNickname: string | null): BatchStep[] {
    return [
      { statement: resolveReportStatement({ db, id: report.id, status, now }), expectRows: 1 },
      { statement: resolveReportGroupStatement(group) },
      ...(newNickname === null
        ? []
        : [{ statement: nicknameResetStatement({ db, userId: report.reportedUserId, from: report.nickname, to: newNickname, now }), expectRows: 1 }]),
      {
        statement: auditEventStatement({
          db,
          actorId,
          action: input.action === "reset" ? "report.reset" : "report.dismiss",
          targetType: "nickname_report",
          targetId: report.id,
          metadata: { reportedUserId: report.reportedUserId },
          requestId,
          now,
        }),
      },
    ];
  }

  const attempts = input.action === "reset" ? NICKNAME_RESET_TRIES : 1;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const newNickname = input.action === "reset" ? resetNickname(attempt) : null;
    try {
      await runBatch({ db, steps: steps(newNickname) });
    } catch (error) {
      if (newNickname !== null && isNicknameTaken(error)) continue;
      if (!isBatchGuardError(error)) throw error;
      const latest = await findReport({ db, id: report.id });
      if (latest?.status !== "open") throw reportResolvedError();
      throw nicknameChangedError();
    }
    return { status, resolvedCount: await countResolvedTogether(group), newNickname };
  }
  throw new Error("Could not find a free starting nickname for the reset");
}
