import { sql } from "drizzle-orm";
import { check, index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { user } from "./auth";
import { courses } from "./courses";

// Approve first, then upload (M26, decision 0066): one row per code an AI asked for. It holds hashes only, never the
// device code or the upload token. Only the device-grants feature writes it.

export const DEVICE_GRANT_STATUSES = ["pending", "approved", "denied", "used", "expired"] as const;

export const deviceGrants = sqliteTable(
  "device_grants",
  {
    id: text("id").primaryKey(),
    // SHA-256 (hex) of the secret the AI polls with.
    deviceCodeHash: text("device_code_hash").notNull(),
    // The 8 letters a person checks, without the dash. Not a secret: it does nothing without a signed-in author.
    userCode: text("user_code").notNull(),
    status: text("status", { enum: DEVICE_GRANT_STATUSES }).notNull().default("pending"),
    // The author who pressed Allow. Cascade: a deleted account leaves no working token behind.
    approvedBy: text("approved_by").references(() => user.id, { onDelete: "cascade" }),
    // The course to update; null makes a new draft. Cascade, never set null: that would turn an update into a new draft.
    targetCourseId: text("target_course_id").references(() => courses.id, { onDelete: "cascade" }),
    // The version the author saw when they pressed Allow: the open private update's, else the course's.
    targetVersion: integer("target_version"),
    // Which private update that version belongs to (course_updates.id), null when none was open. Updates count their own
    // versions, so the number alone could match an update started later. Plain text: updates come and go.
    targetUpdateId: text("target_update_id"),
    // SHA-256 (hex) of the upload token, set when it is given out (once).
    uploadTokenHash: text("upload_token_hash"),
    createdAt: integer("created_at").notNull(),
    codeExpiresAt: integer("code_expires_at").notNull(),
    tokenExpiresAt: integer("token_expires_at"),
    lastPolledAt: integer("last_polled_at"),
    // HMAC of the caller's IP, for the cap on open codes. Never the IP.
    createdIpHash: text("created_ip_hash").notNull(),
  },
  (table) => [
    check("device_grants_status", sql`${table.status} in ('pending', 'approved', 'denied', 'used', 'expired')`),
    check("device_grants_user_code", sql`length(${table.userCode}) = 8`),
    check("device_grants_approved_by", sql`${table.status} not in ('approved', 'used') or ${table.approvedBy} is not null`),
    check(
      "device_grants_target",
      sql`(${table.targetCourseId} is null) = (${table.targetVersion} is null) and (${table.targetUpdateId} is null or ${table.targetCourseId} is not null)`,
    ),
    // A token exists only after an approval, always with its expiry, and a used grant had one.
    check(
      "device_grants_token",
      sql`(${table.uploadTokenHash} is null) = (${table.tokenExpiresAt} is null) and (${table.uploadTokenHash} is null or ${table.status} in ('approved', 'used')) and (${table.status} <> 'used' or ${table.uploadTokenHash} is not null)`,
    ),
    uniqueIndex("device_grants_device_code_unique").on(table.deviceCodeHash),
    uniqueIndex("device_grants_upload_token_unique").on(table.uploadTokenHash),
    // Letters are free again once the code is decided or expired.
    uniqueIndex("device_grants_open_user_code_unique").on(table.userCode).where(sql`status = 'pending'`),
    index("device_grants_open_ip_idx").on(table.createdIpHash, table.codeExpiresAt).where(sql`status = 'pending'`),
    // For the two cascades.
    index("device_grants_approved_by_idx").on(table.approvedBy),
    index("device_grants_target_course_idx").on(table.targetCourseId),
  ],
);
