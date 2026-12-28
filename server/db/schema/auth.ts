import { sql } from "drizzle-orm";
import { check, index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

// Better Auth's four tables (data-model.md "Better Auth tables"). Only Better Auth writes them, through its
// drizzle adapter: the property names below are Better Auth's field names, the columns are snake_case.
// Times are UTC milliseconds (timestamp_ms), like every other table.
// Ours: user.is_admin, user.author_status, its revoke reason and the suspension fields (all input: false; decisions 0067, 0068), and
// session.absolute_expires_at (Better Auth 1.7 has no absolute session lifetime; decision 0013). The fifth table,
// apikey, is the @better-auth/api-key plugin's (M22, decision 0058); its checks are ours.
//
// The database still has user.is_author, unused since M27: a table check names it, so SQLite can't drop it without
// rebuilding `user`, and that would delete every session and account by cascade. Never read it (a test checks).

export const AUTHOR_STATUSES = ["none", "active", "revoked"] as const;

export const user = sqliteTable(
  "user",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    email: text("email").notNull().unique(),
    emailVerified: integer("email_verified", { mode: "boolean" }).notNull().default(false),
    image: text("image"),
    // The platform admin. No route sets it: only `pnpm admin:grant` (M27).
    isAdmin: integer("is_admin", { mode: "boolean" }).notNull().default(false),
    // 'active' = may write their own courses. Set only by the admin: application.approve, author.grant, .revoke, .restore.
    authorStatus: text("author_status", { enum: AUTHOR_STATUSES }).notNull().default("none"),
    // Why the admin revoked the author (M28, decision 0068); restoring clears it.
    authorRevokedReason: text("author_revoked_reason"),
    // Suspension (M28, decision 0068): admin.user.suspend sets all three, admin.user.unsuspend clears them.
    suspendedAt: integer("suspended_at", { mode: "timestamp_ms" }),
    suspendedReason: text("suspended_reason"),
    suspendedBy: text("suspended_by"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [
    check("user_is_admin", sql`${table.isAdmin} in (0, 1)`),
    check("user_author_status", sql`${table.authorStatus} in ('none', 'active', 'revoked')`),
    check(
      "user_suspension",
      sql`(${table.suspendedAt} is null and ${table.suspendedReason} is null and ${table.suspendedBy} is null) or (${table.suspendedAt} is not null and ${table.suspendedBy} is not null)`,
    ),
    check(
      "user_author_revoked_reason",
      sql`${table.authorRevokedReason} is null or (${table.authorStatus} = 'revoked' and length(trim(${table.authorRevokedReason})) between 1 and 500)`,
    ),
    check("user_email_verified", sql`${table.emailVerified} in (0, 1)`),
  ],
);

export const session = sqliteTable(
  "session",
  {
    id: text("id").primaryKey(),
    // Idle limit: Better Auth moves this forward while the session is used (decision 0013).
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    // Absolute limit: set once when the session is made, never moved. getActor ends the session after it.
    absoluteExpiresAt: integer("absolute_expires_at", { mode: "timestamp_ms" }).notNull(),
    token: text("token").notNull().unique(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [index("session_user_id_idx").on(table.userId)],
);

export const account = sqliteTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: integer("access_token_expires_at", { mode: "timestamp_ms" }),
    refreshTokenExpiresAt: integer("refresh_token_expires_at", { mode: "timestamp_ms" }),
    scope: text("scope"),
    // Password hash for email/password accounts (Better Auth hashes it; never selected by app code).
    password: text("password"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [index("account_user_id_idx").on(table.userId)],
);

export const verification = sqliteTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [index("verification_identifier_idx").on(table.identifier)],
);

/**
 * API keys for course import (M22, decision 0058): the @better-auth/api-key plugin's table, written by the plugin
 * (create, verify) and by server/auth/api-key-rows.ts (list, revoke). Only the SHA-256 hash of a key is stored, never
 * the key. Every column the installed plugin's schema names is here, though this app uses no refill, quota or
 * metadata. end_email_at is the one column of ours, unused (decision 0085). A key belongs to a user (reference_id) and goes when the user goes.
 */
export const apikey = sqliteTable(
  "apikey",
  {
    id: text("id").primaryKey(),
    configId: text("config_id").notNull().default("default"),
    name: text("name"),
    // The key's first characters (prefix included), shown in the list so the author can tell keys apart.
    start: text("start"),
    // The user who owns the key (references "user" in the plugin config).
    referenceId: text("reference_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    prefix: text("prefix"),
    // The SHA-256 hash of the key (base64url), never the key itself.
    key: text("key").notNull(),
    refillInterval: integer("refill_interval"),
    refillAmount: integer("refill_amount"),
    lastRefillAt: integer("last_refill_at", { mode: "timestamp_ms" }),
    enabled: integer("enabled", { mode: "boolean" }).default(true),
    // The per-key limit (30 calls an hour, decision 0058), kept in the row by the plugin.
    rateLimitEnabled: integer("rate_limit_enabled", { mode: "boolean" }).default(true),
    rateLimitTimeWindow: integer("rate_limit_time_window"),
    rateLimitMax: integer("rate_limit_max"),
    requestCount: integer("request_count").default(0),
    remaining: integer("remaining"),
    // The last allowed call: shown as "last used".
    lastRequest: integer("last_request", { mode: "timestamp_ms" }),
    // Nullable in the plugin's schema; the CHECK below makes every key expire (7, 30 or 90 days).
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
    // JSON, for example {"course":["import","replace"]}. Set only by server calls.
    permissions: text("permissions"),
    metadata: text("metadata"),
    // Ours, not the plugin's, and unused since that email was removed (decision 0085): nothing reads or writes it. Kept
    // so the table and its migrations stay as they are.
    endEmailAt: integer("end_email_at", { mode: "timestamp_ms" }),
  },
  (table) => [
    uniqueIndex("apikey_key_unique").on(table.key),
    index("apikey_reference_id_idx").on(table.referenceId),
    check("apikey_expires_at_required", sql`${table.expiresAt} is not null`),
    check("apikey_permissions_json", sql`${table.permissions} is null or json_valid(${table.permissions})`),
  ],
);
