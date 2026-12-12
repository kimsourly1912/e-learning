import type { BoardEntry } from "#shared/contracts/leaderboard";
import type { BoardRow } from "#server/features/points";
import type { BoardProfile } from "#server/features/profiles";

// What leaves the server for a board: rank, nickname, avatar, points and whether the row is the caller's. Never a user
// id, an email or a real name (spec "Privacy").

export interface ToBoardEntriesOptions {
  rows: readonly BoardRow[];
  profiles: ReadonlyMap<string, BoardProfile>;
  /** The caller's user id from the session, or null. */
  meId: string | null;
}

/**
 * Board rows in rank order to entries. A row whose learner has no profile, or hid between the two reads, is left out
 * and the ranks close up, so a hidden learner never shows even in that moment.
 */
export function toBoardEntries(options: ToBoardEntriesOptions): BoardEntry[] {
  const { rows, profiles, meId } = options;
  const entries: BoardEntry[] = [];
  for (const row of rows) {
    const profile = profiles.get(row.userId);
    if (!profile || profile.hidden) continue;
    entries.push({ rank: entries.length + 1, nickname: profile.nickname, avatarId: profile.avatarId, points: row.points, isMe: row.userId === meId });
  }
  return entries;
}
