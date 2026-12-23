import type { AuditAction } from "#shared/audit";
import type { AuthorProfileUpdateInput, AuthorProfileView } from "#shared/contracts/author";
import type { Actor } from "#server/auth/actor";
import { requireUserId } from "#server/auth/actor";
import { auditEventStatement } from "#server/features/audit";
import { isBatchGuardError, runBatch } from "#server/utils/batch";
import type { Db } from "#server/utils/db";
import { sharedError } from "#server/utils/errors";
import { publicNameChangeTooSoonError, publicNameTakenError, staleVersionError } from "./authors.errors";
import { toAuthorProfileView } from "./authors.mappers";
import {
  countApplications,
  findAuthorProfile,
  findLastRejectedAt,
  findNewestApplication,
  listApplicationRowsOfUser,
  listPublicNames,
  publicNameLikeQuery,
  updateAuthorProfileStatement,
} from "./authors.repository";
import type { UserOptions } from "./authors.repository";
import { applicationState, nextPublicNameChangeAt, PUBLIC_NAME_CHANGE_WAIT_MS, reapplyAt } from "./authors.rules";
import { isPublicNameTaken, requirePublicName } from "./public-names.service";

// What an author shows in public, and the short facts other features ask for (M27, decision 0067).

/** Public names by user id, for course cards, course pages and the verify page. A user without a profile is left out. */
export async function getPublicNames(options: { db: Db; userIds: string[] }) {
  const { db, userIds } = options;
  if (userIds.length === 0) return new Map<string, string>();
  const rows = await listPublicNames({ db, userIds: [...new Set(userIds)] });
  return new Map(rows.map((row) => [row.userId, row.publicName]));
}

/** Every author request the user made, newest first, for the admin who looks at their account (M28). */
export function listApplicationsOfUser(options: UserOptions) {
  return listApplicationRowsOfUser(options);
}

/** A subquery of the users whose public name contains this text, for the admin's search (M28). */
export function userIdsWithPublicNameLike(options: { db: Db; search: string }) {
  return publicNameLikeQuery(options);
}

/** The user's newest request and the wait after a rejection, together: the header and the apply page use the same. */
export async function getApplicationStanding(options: UserOptions & { now: number }) {
  const { now } = options;
  const [application, rejectedAt] = await Promise.all([findNewestApplication(options), findLastRejectedAt(options)]);
  return { application: application ?? null, state: applicationState(application?.status ?? null), reapplyAt: reapplyAt({ rejectedAt, now }) };
}

/** Requests waiting for the admin (the admin's stats, M28). */
export async function countPendingApplications(db: Db) {
  return (await countApplications(db)).pending;
}

export async function getMyAuthorProfile(options: { db: Db; actor: Actor; now: number }): Promise<AuthorProfileView> {
  const { db, actor, now } = options;
  const row = await findAuthorProfile({ db, userId: requireUserId(actor) });
  if (!row) throw sharedError({ code: "NOT_FOUND" });
  return toAuthorProfileView({ row, now });
}

export interface UpdateAuthorProfileOptions {
  db: Db;
  actor: Actor;
  input: AuthorProfileUpdateInput;
  requestId: string | null;
  now: number;
}

/**
 * The caller's own name and bio. Only a new name is checked, starts the 30-day wait and is audited as a name change: a
 * name the rules refuse later still lets its author edit the bio. The update's SQL decides the wait.
 */
export async function updateMyAuthorProfile(options: UpdateAuthorProfileOptions): Promise<AuthorProfileView> {
  const { db, actor, input, requestId, now } = options;
  const { expectedVersion, publicName, bio } = input;
  const userId = requireUserId(actor);
  const current = await findAuthorProfile({ db, userId });
  if (!current) throw sharedError({ code: "NOT_FOUND" });
  if (current.version !== expectedVersion) throw staleVersionError(current.version);
  const newName = publicName === current.publicName ? null : await requirePublicName({ db, userId, publicName });
  const actions: AuditAction[] = [
    ...(newName ? (["author.publicName.change"] as const) : []),
    ...(newName && bio === current.bio ? [] : (["author.profile.update"] as const)),
  ];
  try {
    await runBatch({
      db,
      steps: [
        {
          statement: updateAuthorProfileStatement({ db, userId, expectedVersion, bio, newName, changedBefore: now - PUBLIC_NAME_CHANGE_WAIT_MS, now }),
          expectRows: 1,
        },
        // No name or bio: audit rows outlive the account and hold no typed text.
        ...actions.map((action) => ({ statement: auditEventStatement({ db, actorId: userId, action, targetType: "user", targetId: userId, requestId, now }) })),
      ],
    });
  } catch (error) {
    if (isPublicNameTaken(error)) throw publicNameTakenError();
    if (!isBatchGuardError(error)) throw error;
    const latest = await findAuthorProfile({ db, userId });
    if (!latest) throw sharedError({ code: "NOT_FOUND" });
    const opensAt = nextPublicNameChangeAt({ changedAt: latest.publicNameChangedAt, now });
    if (latest.version === expectedVersion && opensAt !== null) throw publicNameChangeTooSoonError(opensAt);
    throw staleVersionError(latest.version);
  }
  return toAuthorProfileView({
    row: { publicName, bio, version: expectedVersion + 1, publicNameChangedAt: newName ? now : current.publicNameChangedAt },
    now,
  });
}
