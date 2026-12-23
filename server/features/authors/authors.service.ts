import type { AuthorProfileUpdateInput, AuthorProfileView } from "#shared/contracts/author";
import type { Actor } from "#server/auth/actor";
import { requireUserId } from "#server/auth/actor";
import { auditEventStatement } from "#server/features/audit";
import { isPublicNameBanned } from "#server/features/profiles";
import { isBatchGuardError, runBatch } from "#server/utils/batch";
import type { Db } from "#server/utils/db";
import { sharedError } from "#server/utils/errors";
import { publicNameNotAllowedError, staleVersionError } from "./authors.errors";
import { toAuthorProfileView } from "./authors.mappers";
import {
  findAuthorProfile,
  findLastRejectedAt,
  findNewestApplication,
  listApplicationRowsOfUser,
  listPublicNames,
  publicNameLikeQuery,
  updateAuthorProfileStatement,
} from "./authors.repository";
import type { UserOptions } from "./authors.repository";
import { applicationState, reapplyAt } from "./authors.rules";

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

export async function getMyAuthorProfile(options: { db: Db; actor: Actor }): Promise<AuthorProfileView> {
  const { db, actor } = options;
  const row = await findAuthorProfile({ db, userId: requireUserId(actor) });
  if (!row) throw sharedError({ code: "NOT_FOUND" });
  return toAuthorProfileView(row);
}

export interface UpdateAuthorProfileOptions {
  db: Db;
  actor: Actor;
  input: AuthorProfileUpdateInput;
  requestId: string | null;
  now: number;
}

export async function updateMyAuthorProfile(options: UpdateAuthorProfileOptions): Promise<AuthorProfileView> {
  const { db, actor, input, requestId, now } = options;
  const { expectedVersion, publicName, bio } = input;
  const userId = requireUserId(actor);
  const current = await findAuthorProfile({ db, userId });
  if (!current) throw sharedError({ code: "NOT_FOUND" });
  if (current.version !== expectedVersion) throw staleVersionError(current.version);
  // Only a new name is checked: a name the word list refuses later still lets its author edit the bio.
  if (publicName !== current.publicName && isPublicNameBanned(publicName)) throw publicNameNotAllowedError();
  try {
    await runBatch({
      db,
      steps: [
        { statement: updateAuthorProfileStatement({ db, userId, expectedVersion, publicName, bio, now }), expectRows: 1 },
        // No name or bio: audit rows outlive the account and hold no typed text.
        { statement: auditEventStatement({ db, actorId: userId, action: "author.profile.update", targetType: "user", targetId: userId, requestId, now }) },
      ],
    });
  } catch (error) {
    if (!isBatchGuardError(error)) throw error;
    const latest = await findAuthorProfile({ db, userId });
    if (!latest) throw sharedError({ code: "NOT_FOUND" });
    throw staleVersionError(latest.version);
  }
  return { publicName, bio, version: expectedVersion + 1 };
}
