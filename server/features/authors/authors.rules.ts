import type { ApplicationState } from "#shared/authors";
import { isPublicNameBanned } from "#server/features/profiles";
import type { authorApplications } from "#server/db/schema/authors";

// Pure author rules, tested without a database (M27, decision 0067).

export type ApplicationRow = typeof authorApplications.$inferSelect;

/** After a rejection a learner waits 30 days, counted from the decision. After a withdrawal there is no wait. */
export const REAPPLY_WAIT_MS = 30 * 24 * 60 * 60 * 1000;

export interface ReapplyOptions {
  /** The caller's newest rejection, or null. */
  rejectedAt: number | null;
  now: number;
}

/** When the caller may apply again, or null when there is no wait now. */
export function reapplyAt(options: ReapplyOptions) {
  const { rejectedAt, now } = options;
  if (rejectedAt === null) return null;
  const at = rejectedAt + REAPPLY_WAIT_MS;
  return now >= at ? null : at;
}

/** What the header shows for the caller's newest request. A withdrawn or approved one counts as none. */
export function applicationState(status: ApplicationRow["status"] | null): ApplicationState {
  return status === "pending" || status === "rejected" ? status : "none";
}

/**
 * The name made comparable (decision 0078): two authors can't hold names with the same key. Case, spaces and punctuation
 * don't count. Combining marks do: Khmer vowels are combining marks, so without them different Khmer names would be equal.
 * Migration 0025 has the same rule in SQL for the names that were there before.
 */
export function publicNameKey(publicName: string) {
  return publicName.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}\p{M}]+/gu, "");
}

/** Words that would make an author look like the site itself (decision 0078). These are refused anywhere in the key. */
const RESERVED_ANYWHERE = ["angder", "administrator"];
/** These only as a whole word or the whole name: "Badminton" and "Steam" hold them by chance. */
const RESERVED_WORDS = ["official", "admin", "support", "staff", "team", "moderator"];
/** Also a whole word, but a real first name too: a hyphen doesn't end it, so "Jean-Claude Sok" passes. */
const RESERVED_FIRST_NAME = "claude";

/** Splits where a word ends: anything but letters, numbers, marks, hyphens and apostrophes, which join a word. */
const JOINED_WORD_END = /[^\p{L}\p{N}\p{M}\-\u2010'\u2018\u2019]+/u;
/** The same, but a hyphen ends a word too. */
const HYPHENATED_WORD_END = /[^\p{L}\p{N}\p{M}'\u2018\u2019]+/u;

/** The name's words, each as a key, split at `end`. */
function publicNameWords(end: RegExp) {
  return (publicName: string) => publicName.normalize("NFKC").split(end).map(publicNameKey);
}
const joinedWords = publicNameWords(JOINED_WORD_END);
const hyphenatedWords = publicNameWords(HYPHENATED_WORD_END);

/** Why this name can't be anyone's public name, or null. Whether another author holds it is the database's to say. */
export function publicNameProblem(publicName: string): "reserved" | "not_allowed" | null {
  const key = publicNameKey(publicName);
  // The key too: "A.D.M.I.N" is five words. Both splits: joined catches "Ad-min", hyphenated catches "The-Admin".
  const joined = [key, ...joinedWords(publicName)];
  const words = [...joined, ...hyphenatedWords(publicName)];
  if (
    RESERVED_ANYWHERE.some((word) => key.includes(word)) ||
    RESERVED_WORDS.some((word) => words.includes(word)) ||
    joined.includes(RESERVED_FIRST_NAME)
  ) return "reserved";
  return key === "" || isPublicNameBanned(publicName) ? "not_allowed" : null;
}

/** A public name changes at most once every 30 days. The first change after the approval is free. */
export const PUBLIC_NAME_CHANGE_WAIT_MS = 30 * 24 * 60 * 60 * 1000;

export interface PublicNameWaitOptions {
  /** author_profiles.public_name_changed_at: null until the first change. */
  changedAt: number | null;
  now: number;
}

/** When the public name may change again, or null if it may change now. The update's SQL decides (updateAuthorProfileStatement). */
export function nextPublicNameChangeAt(options: PublicNameWaitOptions) {
  const { changedAt, now } = options;
  if (changedAt === null) return null;
  const next = changedAt + PUBLIC_NAME_CHANGE_WAIT_MS;
  return now >= next ? null : next;
}

export interface NewAuthorFacts {
  authorStatus: "none" | "active" | "revoked";
  emailVerified: boolean;
  suspendedAt: number | null;
}

export type NewAuthorRefusal = NonNullable<ReturnType<typeof newAuthorRefusal>>;

/**
 * Why this account can't become an author now, or null. One rule for the admin's lookup, grant and approval and the
 * learner's request. mayBecomeAuthor (auth/account-rows.ts) is the same rule inside the batch.
 */
export function newAuthorRefusal(account: NewAuthorFacts) {
  if (account.authorStatus === "revoked") return "AUTHOR_REVOKED" as const;
  if (account.authorStatus !== "none") return "ALREADY_AUTHOR" as const;
  if (account.suspendedAt !== null) return "USER_SUSPENDED" as const;
  return account.emailVerified ? null : ("USER_NOT_VERIFIED" as const);
}
