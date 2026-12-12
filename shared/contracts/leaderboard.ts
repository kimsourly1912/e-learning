import * as v from "valibot";
import { AVATAR_IDS } from "#shared/profiles";
import { contractBase } from "./base";

// The leaderboards (plan M12; spec "Leaderboard"). Anyone may read them. A row shows a nickname, an avatar and points:
// never a user id, an email or a real name. Ranks are worked out on the server from the stored totals: more points
// first, then who reached the score first. Hidden learners are left out at once.

export const boardEntrySchema = v.object({
  rank: v.number(),
  nickname: v.string(),
  avatarId: v.picklist(AVATAR_IDS),
  points: v.number(),
  /** The row is the caller's own (from the session). */
  isMe: v.boolean(),
});

/** The caller's own place. Null for a visitor and the author's account (which never earns points). */
export const boardMeSchema = v.nullable(
  v.object({
    /** False until the email is verified: points (and a place) start then. */
    emailVerified: v.boolean(),
    /** The learner chose to hide from the leaderboard: no rank, points still count. */
    hidden: v.boolean(),
    /** This board's points (0 if none). */
    points: v.number(),
    /** 1 for first; null when hidden or without points on this board. */
    rank: v.nullable(v.number()),
  }),
);

export const weeklyBoardViewSchema = v.object({
  /** The Monday (Cambodia time) the week started, "YYYY-MM-DD". It resets Monday 00:00 Cambodia time. */
  weekStart: v.string(),
  /** The top 50. */
  entries: v.array(boardEntrySchema),
  me: boardMeSchema,
  /** Last week's top 3, as the board stands now (a learner who hid since is left out). */
  lastWeek: v.object({ weekStart: v.string(), entries: v.array(boardEntrySchema) }),
});

export const allTimeBoardViewSchema = v.object({
  entries: v.array(boardEntrySchema),
  me: boardMeSchema,
});

export type BoardEntry = v.InferOutput<typeof boardEntrySchema>;
export type BoardMe = v.InferOutput<typeof boardMeSchema>;
export type WeeklyBoardView = v.InferOutput<typeof weeklyBoardViewSchema>;
export type AllTimeBoardView = v.InferOutput<typeof allTimeBoardViewSchema>;

export const leaderboardContract = {
  /**
   * Anyone. GET, so a server-rendered page can call it (decision 0023); such a call is always a visitor's, so `me` is
   * filled only by the browser's own call with its session.
   */
  weekly: contractBase.meta({ policy: "leaderboard.weekly" }).route({ method: "GET" }).output(weeklyBoardViewSchema),
  /** Anyone. Same rules as weekly, on all-time totals. */
  allTime: contractBase.meta({ policy: "leaderboard.allTime" }).route({ method: "GET" }).output(allTimeBoardViewSchema),
};
