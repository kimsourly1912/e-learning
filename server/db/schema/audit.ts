import { sql } from "drizzle-orm";
import { check, index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

// Author actions and account deletions. actor_id is plain text, not a foreign key,
// so history survives a deleted user. metadata_json never holds names or emails.
export const auditEvents = sqliteTable(
  "audit_events",
  {
    id: text("id").primaryKey(),
    actorId: text("actor_id"),
    action: text("action").notNull(),
    targetType: text("target_type").notNull(),
    targetId: text("target_id").notNull(),
    metadataJson: text("metadata_json").notNull().default("{}"),
    requestId: text("request_id"),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    check("audit_events_metadata_json", sql`json_valid(${table.metadataJson})`),
    index("audit_events_target_idx").on(table.targetType, table.targetId, table.createdAt),
    // The admin's actor filter (M28).
    index("audit_events_actor_idx").on(table.actorId, table.createdAt),
    index("audit_events_created_at_idx").on(table.createdAt),
  ],
);
