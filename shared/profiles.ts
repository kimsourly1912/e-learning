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
