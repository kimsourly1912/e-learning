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

// Words no nickname may contain, checked after normalizing (see normalizeForBanCheck). Kept to clear,
// unambiguous words: a short word like "ass" would refuse "class" and "Cassie". Substring matching still
// refuses a few innocent names (the "Scunthorpe problem"); the learner picks another. The owner extends this list.
const BANNED_PARTS = [
  "fuck", "shit", "cunt", "bitch", "whore", "slut", "nigger", "nigga", "faggot", "retard",
  "rape", "porn", "nazi", "hitler", "pussy", "wank", "bastard",
];

// Names that would look official. Refused as the whole nickname, also with digits at the end ("admin7").
const RESERVED_NAMES = [
  "admin", "administrator", "moderator", "mod", "support", "staff", "official", "author", "system",
  "root", "owner", "teacher", "angder", "elearning", "help", "security",
];

const LEET: Record<string, string> = { 0: "o", 1: "i", 3: "e", 4: "a", 5: "s", 7: "t", 8: "b", 9: "g" };

/** Lower case, underscores removed, common digit-for-letter swaps undone ("Sh1t_" -> "shit"). */
export function normalizeForBanCheck(nickname: string) {
  return nickname
    .toLowerCase()
    .replaceAll("_", "")
    .replace(/[0-9]/g, (digit) => LEET[digit] ?? digit);
}

/** True if the nickname contains a banned word or is a reserved name. */
export function isNicknameBanned(nickname: string) {
  const normalized = normalizeForBanCheck(nickname);
  if (BANNED_PARTS.some((part) => normalized.includes(part))) return true;
  const withoutTrailingDigits = nickname.toLowerCase().replaceAll("_", "").replace(/[0-9]+$/, "");
  return RESERVED_NAMES.includes(withoutTrailingDigits);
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
