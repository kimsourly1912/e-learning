import { sql } from "drizzle-orm";
import { check, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { user } from "./auth";

// One row per user (data-model.md "profiles"). Made by Better Auth's user-created hook and re-made on read
// if missing. Only the profiles feature writes it. Avatar ids are listed in code (shared/profiles.ts).
export const profiles = sqliteTable(
  "profiles",
  {
    userId: text("user_id")
      .primaryKey()
      .references(() => user.id, { onDelete: "cascade" }),
    nickname: text("nickname").notNull(),
    // Null while the starting nickname is unchanged. The 30-day wait counts from here.
    nicknameChangedAt: integer("nickname_changed_at"),
    avatarId: text("avatar_id").notNull(),
    // Typed at the first certificate (M10). Never shown on the leaderboard.
    certificateName: text("certificate_name"),
    hideFromLeaderboard: integer("hide_from_leaderboard", { mode: "boolean" }).notNull().default(false),
    version: integer("version").notNull().default(1),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    check(
      "profiles_nickname_format",
      sql`length(${table.nickname}) between 3 and 20 and ${table.nickname} not glob '*[^A-Za-z0-9_]*'`,
    ),
    check(
      "profiles_certificate_name_length",
      sql`${table.certificateName} is null or length(trim(${table.certificateName})) between 1 and 100`,
    ),
    check("profiles_hide_from_leaderboard", sql`${table.hideFromLeaderboard} in (0, 1)`),
    check("profiles_version", sql`${table.version} >= 1`),
    // Two learners can't hold "Dara" and "dara", even when two saves race.
    uniqueIndex("profiles_nickname_unique").on(sql`lower(${table.nickname})`),
  ],
);
