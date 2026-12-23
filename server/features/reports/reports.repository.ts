import { and, asc, count, eq, max, min } from "drizzle-orm";
import { nicknameReports } from "#server/db/schema/reports";
import type { Db } from "#server/utils/db";

// Reads run; writes return statements for the service's one batch.

type ResolvedStatus = "dismissed" | "actioned";

export interface InsertReportOptions {
  db: Db;
  id: string;
  reporterUserId: string;
  reportedUserId: string;
  nickname: string;
  now: number;
}

/** A new open report. A second one from the same reporter for the same nickname fails on nickname_reports_once_unique. */
export function insertReportStatement(options: InsertReportOptions) {
  const { db, id, reporterUserId, reportedUserId, nickname, now } = options;
  return db.insert(nicknameReports).values({ id, reporterUserId, reportedUserId, nickname, createdAt: now });
}

export function findReport(options: { db: Db; id: string }) {
  const { db, id } = options;
  return db.select().from(nicknameReports).where(eq(nicknameReports.id, id)).get();
}

/**
 * The review queue: open reports grouped by learner and nickname, oldest first (nickname_reports_queue_idx). Ids are
 * UUID v7, so the smallest id of a group is its oldest report.
 */
export function listOpenReportGroups(options: { db: Db; limit: number }) {
  const { db, limit } = options;
  const firstReportedAt = min(nicknameReports.createdAt);
  return db
    .select({
      reportId: min(nicknameReports.id),
      reportedUserId: nicknameReports.reportedUserId,
      nickname: nicknameReports.nickname,
      reportCount: count(),
      firstReportedAt,
      lastReportedAt: max(nicknameReports.createdAt),
    })
    .from(nicknameReports)
    .where(eq(nicknameReports.status, "open"))
    .groupBy(nicknameReports.reportedUserId, nicknameReports.nickname)
    .orderBy(asc(firstReportedAt))
    .limit(limit)
    .all();
}

/** The open reports of one learner, grouped by the nickname they flagged, oldest first (nickname_reports_reported_idx). */
export function listOpenReportGroupsOf(options: { db: Db; userId: string }) {
  const { db, userId } = options;
  const firstReportedAt = min(nicknameReports.createdAt);
  return db
    .select({ nickname: nicknameReports.nickname, reportCount: count(), firstReportedAt, lastReportedAt: max(nicknameReports.createdAt) })
    .from(nicknameReports)
    .where(and(eq(nicknameReports.reportedUserId, userId), eq(nicknameReports.status, "open")))
    .groupBy(nicknameReports.nickname)
    .orderBy(asc(firstReportedAt))
    .all();
}

export interface ResolveReportOptions {
  db: Db;
  id: string;
  status: ResolvedStatus;
  now: number;
}

/** Closes this report only while it is open; zero rows means another decision came first (the service guards). */
export function resolveReportStatement(options: ResolveReportOptions) {
  const { db, id, status, now } = options;
  return db
    .update(nicknameReports)
    .set({ status, resolvedAt: now })
    .where(and(eq(nicknameReports.id, id), eq(nicknameReports.status, "open")));
}

export interface ResolveGroupOptions {
  db: Db;
  reportedUserId: string;
  nickname: string;
  status: ResolvedStatus;
  now: number;
}

/** Closes every other open report of the same learner's nickname with the same decision (owner's decision, Dec 12). */
export function resolveReportGroupStatement(options: ResolveGroupOptions) {
  const { db, reportedUserId, nickname, status, now } = options;
  return db
    .update(nicknameReports)
    .set({ status, resolvedAt: now })
    .where(and(eq(nicknameReports.reportedUserId, reportedUserId), eq(nicknameReports.nickname, nickname), eq(nicknameReports.status, "open")));
}

/** How many reports of a learner's nickname one decision closed (they share its status and time). */
export async function countResolvedTogether(options: ResolveGroupOptions) {
  const { db, reportedUserId, nickname, status, now } = options;
  const [row] = await db
    .select({ count: count() })
    .from(nicknameReports)
    .where(
      and(
        eq(nicknameReports.reportedUserId, reportedUserId),
        eq(nicknameReports.nickname, nickname),
        eq(nicknameReports.status, status),
        eq(nicknameReports.resolvedAt, now),
      ),
    )
    .all();
  return row?.count ?? 0;
}

export function countOpenNicknameReports(db: Db) {
  return db.$count(nicknameReports, eq(nicknameReports.status, "open"));
}
