import type { ProfileView } from "#shared/contracts/profile";
import { AVATAR_IDS, DEFAULT_AVATAR_ID } from "#shared/profiles";
import type { AvatarId } from "#shared/profiles";
import type { ProfileRow } from "./profiles.repository";
import { nextNicknameChangeAt } from "./profiles.rules";

function toAvatarId(value: string): AvatarId {
  // A preset removed from the list later falls back to the default instead of breaking the page.
  return (AVATAR_IDS as readonly string[]).includes(value) ? (value as AvatarId) : DEFAULT_AVATAR_ID;
}

/** What the learner sees of their own profile. The certificate name is left out until M10 needs it. */
export function toProfileView(row: ProfileRow, now: number): ProfileView {
  return {
    nickname: row.nickname,
    avatarId: toAvatarId(row.avatarId),
    hideFromLeaderboard: row.hideFromLeaderboard,
    version: row.version,
    nicknameChangedAt: row.nicknameChangedAt,
    nextNicknameChangeAt: nextNicknameChangeAt({ changedAt: row.nicknameChangedAt, now }),
  };
}
