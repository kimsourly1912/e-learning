// Pure profile rules, tested without a database.

/** The nickname may change once every 30 days. The first change from the starting nickname is free. */
export const NICKNAME_CHANGE_WAIT_MS = 30 * 24 * 60 * 60 * 1000;

export interface NicknameWaitOptions {
  /** profiles.nickname_changed_at: null while the starting nickname is unchanged. */
  changedAt: number | null;
  now: number;
}

/** The earliest time the nickname may change again, or null if it may change now. */
export function nextNicknameChangeAt(options: NicknameWaitOptions) {
  const { changedAt, now } = options;
  if (changedAt === null) return null;
  const next = changedAt + NICKNAME_CHANGE_WAIT_MS;
  return now >= next ? null : next;
}

// Banned words come in two lists, both checked after normalizing (see normalizeForBanCheck). The owner extends them.
//
// Refused anywhere in the nickname: long words that don't occur inside ordinary words or names.
const BANNED_ANYWHERE = [
  "fuck", "nigger", "nigga", "faggot", "bitch", "whore", "hitler", "bastard", "pussy", "retard",
];

// Refused only as the whole nickname or as one underscore-separated part of it ("porn", "porn_king", "Sh1t_head").
// Each sits inside ordinary words and names: "therapist", "grapes", "Siriporn", "Yoshito", "Nazir". Joined
// compounds such as "shithead" pass; add those to BANNED_ANYWHERE if they show up.
const BANNED_WHOLE_PARTS = ["rape", "porn", "shit", "cunt", "slut", "wank", "nazi"];

// Names that would look official. Refused as the whole nickname, also with digit swaps ("4dmin") and digits
// at the end ("admin7").
const RESERVED_NAMES = [
  "admin", "administrator", "moderator", "mod", "support", "staff", "official", "author", "system",
  "root", "owner", "teacher", "angder", "elearning", "help", "security",
];

const LEET: Record<string, string> = { 0: "o", 1: "i", 3: "e", 4: "a", 5: "s", 7: "t", 8: "b", 9: "g" };

function undoDigitSwaps(text: string) {
  return text.replace(/[0-9]/g, (digit) => LEET[digit] ?? digit);
}

/** Lower case, underscores removed, common digit-for-letter swaps undone ("Sh1t_" -> "shit"). */
export function normalizeForBanCheck(nickname: string) {
  return undoDigitSwaps(nickname.toLowerCase().replaceAll("_", ""));
}

/** A word or part as the ban check compares it: digits at the end dropped ("porn2024"), the rest unswapped ("4dmin"). */
function comparable(text: string) {
  return undoDigitSwaps(text.toLowerCase().replace(/[0-9]+$/, ""));
}

/** True if the nickname contains a banned word or is a reserved name. */
export function isNicknameBanned(nickname: string) {
  if (BANNED_ANYWHERE.some((word) => normalizeForBanCheck(nickname).includes(word))) return true;

  // The whole nickname with underscores removed catches "s_h_i_t"; each part catches "porn_king".
  const candidates = [nickname.replaceAll("_", ""), ...nickname.split("_")].map(comparable);
  if (candidates.some((candidate) => BANNED_WHOLE_PARTS.includes(candidate))) return true;

  return RESERVED_NAMES.includes(comparable(nickname.replaceAll("_", "")));
}

/**
 * The same word lists for an author's public name (M27), which may hold spaces, dots and any script: accents are dropped
 * and everything that isn't a letter or digit counts as a break between parts.
 */
export function isPublicNameBanned(publicName: string) {
  const plain = publicName.normalize("NFKD").replace(/\p{M}/gu, "");
  return isNicknameBanned(plain.replace(/[^\p{L}\p{N}]+/gu, "_"));
}

export interface StartingNicknameOptions {
  /** How many digits after "Learner". 4 first; more once the short ones keep colliding. */
  digits: number;
  /** Random source, injectable for tests. Returns an integer in [0, max). */
  randomInt?: (max: number) => number;
}

function cryptoRandomInt(max: number) {
  const values = new Uint32Array(1);
  crypto.getRandomValues(values);
  return (values[0] ?? 0) % max;
}

/** A starting nickname like "Learner4821". The first digit is never 0, so the length is fixed. */
export function startingNickname(options: StartingNicknameOptions) {
  const { digits, randomInt = cryptoRandomInt } = options;
  const low = 10 ** (digits - 1);
  return `Learner${low + randomInt(9 * low)}`;
}
