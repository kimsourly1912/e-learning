import * as v from "valibot";

// Profile values both sides need: the preset avatars and the nickname format. The server decides every
// rule (banned words, the 30-day wait, uniqueness); forms use these for early messages only.

/** Preset avatars (no uploads in v1). The first is the default. Images live in public/avatars/<id>.svg. */
export const AVATAR_IDS = ["owl", "fox", "cat", "panda", "turtle", "rabbit", "elephant", "tiger"] as const;
export type AvatarId = (typeof AVATAR_IDS)[number];
export const DEFAULT_AVATAR_ID: AvatarId = AVATAR_IDS[0];

export const NICKNAME_MIN = 3;
export const NICKNAME_MAX = 20;
/** Letters, numbers and underscores only (matches the CHECK on profiles.nickname). */
export const NICKNAME_PATTERN = /^[A-Za-z0-9_]+$/;

export const nicknameSchema = v.pipe(
  v.string(),
  v.trim(),
  v.minLength(NICKNAME_MIN, `A nickname has at least ${NICKNAME_MIN} characters`),
  v.maxLength(NICKNAME_MAX, `A nickname has at most ${NICKNAME_MAX} characters`),
  v.regex(NICKNAME_PATTERN, "Use only letters, numbers and underscores"),
);

export const avatarIdSchema = v.picklist(AVATAR_IDS, "Pick one of the avatars");

// The full name on certificates (spec "Certificates": typed at the first certificate, kept apart from the nickname,
// never on the leaderboard). Latin letters only for v1: the certificate font (Lora) has no Khmer glyphs, and pdf-lib
// draws blank boxes for a missing glyph instead of failing, so the rule is enforced when the name is saved (owner's
// decision, Dec 12, 2026; decision 0028). Khmer names come later, with a Khmer font.

export const CERTIFICATE_NAME_MAX = 100;

/**
 * Letters the certificate font draws: A to Z, and the accented Latin letters of Latin-1 and Latin Extended-A
 * (U+00C0 to U+017F without the signs × and ÷ and the obsolete letter ĸ, which Lora lacks). Kept as one string so the
 * server, the form, the database check and the font test (server/features/certificates/tests/name-glyphs.test.ts) read the same list.
 */
export const CERTIFICATE_NAME_LETTERS = "A-Za-zÀ-ÖØ-öø-ķĹ-ſ";

/** Letters plus spaces, hyphens and apostrophes. */
export const CERTIFICATE_NAME_PATTERN = new RegExp(`^[${CERTIFICATE_NAME_LETTERS}' -]+$`);
const HAS_LETTER = new RegExp(`[${CERTIFICATE_NAME_LETTERS}]`);

/**
 * Puts a typed name in its saved form: composed accents (NFC, so "é" typed as e + accent is one letter), a phone's
 * curly apostrophe as a plain one, and single spaces with none at the ends.
 */
export function normalizeCertificateName(value: string) {
  return value.normalize("NFC").replace(/[‘’ʼ]/g, "'").replace(/\s+/g, " ").trim();
}

export const certificateNameSchema = v.pipe(
  v.string(),
  v.transform(normalizeCertificateName),
  v.minLength(1, "Enter your full name"),
  v.maxLength(CERTIFICATE_NAME_MAX, `A name has at most ${CERTIFICATE_NAME_MAX} characters`),
  v.regex(CERTIFICATE_NAME_PATTERN, "Use Latin letters (A to Z, accents allowed), spaces, hyphens and apostrophes only"),
  v.regex(HAS_LETTER, "Enter your full name"),
);
