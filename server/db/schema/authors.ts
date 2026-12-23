import { sql } from "drizzle-orm";
import { check, index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { user } from "./auth";

// Authors (M27, decision 0067): requests to become an author, and what an author shows in public. Only the authors
// feature writes these tables. Both go with the user (cascade).

export const APPLICATION_STATUSES = ["pending", "approved", "rejected", "withdrawn"] as const;

export const authorApplications = sqliteTable(
  "author_applications",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    status: text("status", { enum: APPLICATION_STATUSES }).notNull().default("pending"),
    publicName: text("public_name").notNull(),
    teaches: text("teaches").notNull(),
    // Shown to the admin as text. The server never fetches it.
    sampleUrl: text("sample_url"),
    // The admin's user id as plain text, so the row survives that account.
    decidedBy: text("decided_by"),
    // The 30-day wait after a rejection counts from here.
    decidedAt: integer("decided_at"),
    decisionReason: text("decision_reason"),
    version: integer("version").notNull().default(1),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    check("author_applications_status", sql`${table.status} in ('pending', 'approved', 'rejected', 'withdrawn')`),
    check("author_applications_public_name", sql`length(trim(${table.publicName})) between 2 and 50`),
    check("author_applications_teaches", sql`length(trim(${table.teaches})) between 1 and 500`),
    check(
      "author_applications_sample_url",
      sql`${table.sampleUrl} is null or (length(${table.sampleUrl}) <= 300 and ${table.sampleUrl} glob 'https://?*')`,
    ),
    // Decided exactly when an admin approved or rejected it.
    check(
      "author_applications_decided",
      sql`(${table.status} in ('approved', 'rejected')) = (${table.decidedAt} is not null) and (${table.decidedAt} is null) = (${table.decidedBy} is null) and (${table.decidedAt} is not null or ${table.decisionReason} is null)`,
    ),
    check(
      "author_applications_rejected_reason",
      sql`${table.status} <> 'rejected' or (${table.decisionReason} is not null and length(trim(${table.decisionReason})) between 1 and 500)`,
    ),
    check("author_applications_version", sql`${table.version} >= 1`),
    // One open request per learner, also when two sends race.
    uniqueIndex("author_applications_one_pending").on(table.userId).where(sql`status = 'pending'`),
    index("author_applications_user_idx").on(table.userId, table.createdAt),
    index("author_applications_queue_idx").on(table.status, table.createdAt),
  ],
);

export const authorProfiles = sqliteTable(
  "author_profiles",
  {
    userId: text("user_id")
      .primaryKey()
      .references(() => user.id, { onDelete: "cascade" }),
    // On course cards, course pages and the verify page.
    publicName: text("public_name").notNull(),
    // The name made comparable (publicNameKey in authors.rules.ts), so two authors can't hold look-alike names. Nullable
    // only because the column came later (M28, decision 0078): every write of public_name writes it.
    publicNameKey: text("public_name_key"),
    // Null until the author's first change after the approval. The 30-day wait counts from here.
    publicNameChangedAt: integer("public_name_changed_at"),
    bio: text("bio").notNull().default(""),
    version: integer("version").notNull().default(1),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    check("author_profiles_public_name", sql`length(trim(${table.publicName})) between 2 and 50`),
    check("author_profiles_public_name_key", sql`${table.publicNameKey} is null or length(${table.publicNameKey}) >= 1`),
    check("author_profiles_bio", sql`length(${table.bio}) <= 500`),
    check("author_profiles_version", sql`${table.version} >= 1`),
    uniqueIndex("author_profiles_public_name_key_unique").on(table.publicNameKey),
  ],
);
