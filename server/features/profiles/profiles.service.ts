import { DEFAULT_AVATAR_ID } from "#shared/profiles";
import type { AvatarId } from "#shared/profiles";
import type { ProfileUpdateInput } from "#shared/contracts/profile";
import { isBatchGuardError, runBatch } from "#server/utils/batch";
import type { Db } from "#server/utils/db";
import { isTriggerAbort, isUniqueViolation } from "#server/utils/db-errors";
import { sharedError } from "#server/utils/errors";
import { certificateNameLockedError, nicknameChangeTooSoonError, nicknameNotAllowedError, nicknameTakenError } from "./profiles.errors";
import { toAvatarId, toProfileView } from "./profiles.mappers";
import {
  findProfile,
  findProfileByNickname,
  fixCertificateNameStatement,
  insertProfileStatement,
  listProfilesByIds,
  nicknameLikeQuery,
  resetNicknameStatement,
  updateProfileStatement,
  visibleLearnerIdsQuery,
} from "./profiles.repository";
import type { FixCertificateNameOptions, ProfileChanges, ProfileRow, ResetNicknameOptions } from "./profiles.repository";
import { isNicknameBanned, nextNicknameChangeAt, startingNickname } from "./profiles.rules";
import type { StartingNicknameOptions } from "./profiles.rules";

const NICKNAME_INDEX = "profiles_nickname_unique";
/** The trigger that locks the name after the first certificate (migration 0010). */
const NAME_LOCK_TRIGGER = "CERTIFICATE_NAME_LOCKED";
/** Tries per digit count before moving to longer starting nicknames ("Learner4821", then 6, then 8 digits). */
const TRIES_PER_LENGTH = 4;
const STARTING_DIGITS = [4, 6, 8];

export interface EnsureProfileOptions {
  db: Db;
  userId: string;
  now: number;
  /** Tests inject a fixed random source to force nickname collisions. */
  randomInt?: StartingNicknameOptions["randomInt"];
}

/**
 * Returns the user's profile, making it first if it is missing (Better Auth's user-created hook runs
 * outside our batch, so a failed hook heals here). Safe to run twice at once: the insert changes nothing
 * if the row exists, and a taken starting nickname just tries another one.
 */
export async function ensureProfile(options: EnsureProfileOptions): Promise<ProfileRow> {
  const { db, userId, now, randomInt } = options;
  const existing = await findProfile({ db, userId });
  if (existing) return existing;

  for (const digits of STARTING_DIGITS) {
    for (let attempt = 0; attempt < TRIES_PER_LENGTH; attempt += 1) {
      const nickname = startingNickname({ digits, randomInt });
      try {
        await runBatch({
          db,
          steps: [{
            statement: insertProfileStatement({ db, userId, nickname, avatarId: DEFAULT_AVATAR_ID, now }),
            expectRows: 1,
          }],
        });
      } catch (error) {
        if (!isBatchGuardError(error)) throw error;
        // Zero rows: either another request made the profile first, or the nickname is taken.
      }
      const row = await findProfile({ db, userId });
      if (row) return row;
    }
  }
  throw new Error("Could not find a free starting nickname");
}

export interface GetMyProfileOptions {
  db: Db;
  userId: string;
  now: number;
}

export async function getMyProfile(options: GetMyProfileOptions) {
  const { db, userId, now } = options;
  const row = await ensureProfile({ db, userId, now });
  return toProfileView({ row, now });
}

/**
 * The learner's nickname and avatar, read only: unlike getMyProfile it never creates the profile, so the signed-in
 * summary writes nothing. Null in the rare case the sign-up hook failed and no page has healed it yet.
 */
export async function findMyAvatar(options: { db: Db; userId: string }) {
  const row = await findProfile(options);
  return row ? { nickname: row.nickname, avatarId: toAvatarId(row.avatarId) } : null;
}

export interface UpdateMyProfileOptions {
  db: Db;
  userId: string;
  input: ProfileUpdateInput;
  now: number;
}

function versionConflict(currentVersion: number | undefined) {
  return sharedError({ code: "VERSION_CONFLICT", data: currentVersion === undefined ? {} : { currentVersion } });
}

interface PlanChangesOptions {
  current: ProfileRow;
  input: ProfileUpdateInput;
  now: number;
}

/** Applies the profile rules and returns only the fields that really change. */
function planChanges(options: PlanChangesOptions): ProfileChanges {
  const { current, input, now } = options;
  const changes: ProfileChanges = {};

  if (input.nickname !== undefined && input.nickname !== current.nickname) {
    if (isNicknameBanned(input.nickname)) throw nicknameNotAllowedError();
    const nextChangeAt = nextNicknameChangeAt({ changedAt: current.nicknameChangedAt, now });
    if (nextChangeAt !== null) throw nicknameChangeTooSoonError(nextChangeAt);
    changes.nickname = input.nickname;
    changes.nicknameChangedAt = now;
  }
  if (input.avatarId !== undefined && input.avatarId !== current.avatarId) changes.avatarId = input.avatarId;
  if (input.hideFromLeaderboard !== undefined && input.hideFromLeaderboard !== current.hideFromLeaderboard) {
    changes.hideFromLeaderboard = input.hideFromLeaderboard;
  }
  // Already normalized and checked by the contract's schema (Latin letters only, owner's decision Dec 12, 2026).
  if (input.certificateName !== undefined && input.certificateName !== current.certificateName) {
    changes.certificateName = input.certificateName;
  }
  return changes;
}

/**
 * Saves the learner's own nickname, avatar, leaderboard choice and certificate name. Sends the version it loaded: a stale
 * version gets 409 VERSION_CONFLICT. A nickname someone else holds gets 409 NICKNAME_TAKEN from the
 * unique index, so two racing saves of one nickname can't both win. Once the learner has a certificate, a different
 * certificate name gets 409 CERTIFICATE_NAME_LOCKED from the profiles_certificate_name_locked trigger (owner's
 * decision, Dec 12, 2026), and nothing else in that save is kept either; only the author's fix changes it.
 */
export async function updateMyProfile(options: UpdateMyProfileOptions) {
  const { db, userId, input, now } = options;
  const current = await ensureProfile({ db, userId, now });
  if (current.version !== input.expectedVersion) throw versionConflict(current.version);

  const changes = planChanges({ current, input, now });
  if (Object.keys(changes).length === 0) return toProfileView({ row: current, now });

  try {
    await runBatch({
      db,
      steps: [{
        statement: updateProfileStatement({ db, userId, expectedVersion: input.expectedVersion, changes, now }),
        expectRows: 1,
      }],
    });
  } catch (error) {
    if (isUniqueViolation({ error, indexName: NICKNAME_INDEX })) throw nicknameTakenError();
    if (isTriggerAbort({ error, message: NAME_LOCK_TRIGGER })) throw certificateNameLockedError();
    if (isBatchGuardError(error)) {
      const latest = await findProfile({ db, userId });
      throw versionConflict(latest?.version);
    }
    throw error;
  }

  const saved = await findProfile({ db, userId });
  if (!saved) throw new Error("Profile missing right after update");
  return toProfileView({ row: saved, now });
}

/** The learner's certificate name, or null; read only, never makes the profile (the signed-in summary, M21). */
export async function findMyCertificateName(options: { db: Db; userId: string }) {
  const row = await findProfile(options);
  return row?.certificateName ?? null;
}

/**
 * The learner's certificate name, or null until they type one. Read by the exam (M10): a try can't start without
 * it, and a pass copies it into the certificate.
 */
export async function getCertificateName(options: { db: Db; userId: string; now: number }) {
  const row = await ensureProfile(options);
  return row.certificateName;
}

/**
 * The statement for the admin's typo fix (admin.certificate.fixName) to put in its batch, after the certificate's own
 * update: the learner's profile name follows the correction, but only while it still holds the old name.
 */
export function certificateNameFixStatement(options: FixCertificateNameOptions) {
  return fixCertificateNameStatement(options);
}

// For the leaderboard and nickname reports (M12). Nicknames and avatars are public on the board; nothing else of a
// profile leaves through these.

/** A subquery of the user ids that may appear on the leaderboard (a profile, not hidden), for the board reads. */
export function visibleLearnerIds(options: { db: Db }) {
  return visibleLearnerIdsQuery(options);
}

/** A subquery of the learners whose nickname contains this text, for the admin's search (M28). */
export function userIdsWithNicknameLike(options: { db: Db; search: string }) {
  return nicknameLikeQuery(options);
}

export interface BoardProfile {
  userId: string;
  nickname: string;
  avatarId: AvatarId;
  hidden: boolean;
}

/** Nickname, avatar and hidden flag of these learners, keyed by user id. A learner without a profile is missing. */
export async function getBoardProfiles(options: { db: Db; userIds: readonly string[] }): Promise<Map<string, BoardProfile>> {
  const rows = await listProfilesByIds(options);
  return new Map(rows.map((row) => [row.userId, { userId: row.userId, nickname: row.nickname, avatarId: toAvatarId(row.avatarId), hidden: row.hideFromLeaderboard }]));
}

/** The learner holding a nickname (case doesn't matter, like the unique index), or null. */
export async function findLearnerByNickname(options: { db: Db; nickname: string }) {
  return (await findProfileByNickname(options)) ?? null;
}

/** A new starting nickname for the author's reset, like a new account's ("Learner4821", longer after collisions). */
export function resetNickname(attempt: number) {
  const digits = STARTING_DIGITS[Math.min(Math.floor(attempt / TRIES_PER_LENGTH), STARTING_DIGITS.length - 1)] ?? 8;
  return startingNickname({ digits });
}

/** How many starting nicknames the reset tries before giving up (each try is a full batch). */
export const NICKNAME_RESET_TRIES = TRIES_PER_LENGTH * STARTING_DIGITS.length;

/** True when a batch failed because the new starting nickname was taken (try another). */
export function isNicknameTaken(error: unknown) {
  return isUniqueViolation({ error, indexName: NICKNAME_INDEX });
}

/**
 * The statement for the author's nickname reset (report.resolve), for the reports feature's batch. Changes zero rows if
 * the learner no longer holds the reported nickname; the caller guards for one row.
 */
export function nicknameResetStatement(options: ResetNicknameOptions) {
  return resetNicknameStatement(options);
}
