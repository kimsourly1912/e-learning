import { sql } from "drizzle-orm";
import { check, index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const OUTBOX_KINDS = ["email", "r2_delete"] as const;
export const OUTBOX_STATUSES = ["pending", "sent", "dead"] as const;

// Side effects outside D1 (emails, R2 deletes). Written in the same batch as the change,
// delivered after commit, at least once. See server/features/outbox.
export const outboxMessages = sqliteTable(
  "outbox_messages",
  {
    id: text("id").primaryKey(),
    kind: text("kind", { enum: OUTBOX_KINDS }).notNull(),
    payloadJson: text("payload_json").notNull(),
    status: text("status", { enum: OUTBOX_STATUSES }).notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: integer("next_attempt_at").notNull(),
    // Set while one delivery holds the row, so two deliveries never send it at the same time.
    lockUntil: integer("lock_until"),
    lastError: text("last_error"),
    createdAt: integer("created_at").notNull(),
    sentAt: integer("sent_at"),
  },
  (table) => [
    check("outbox_messages_kind", sql`${table.kind} in ('email', 'r2_delete')`),
    check("outbox_messages_status", sql`${table.status} in ('pending', 'sent', 'dead')`),
    check("outbox_messages_payload_json", sql`json_valid(${table.payloadJson})`),
    check("outbox_messages_attempts", sql`${table.attempts} >= 0`),
    check("outbox_messages_sent_at", sql`(${table.status} = 'sent') = (${table.sentAt} is not null)`),
    check("outbox_messages_last_error_length", sql`length(${table.lastError}) <= 500`),
    index("outbox_messages_due_idx").on(table.status, table.nextAttemptAt),
  ],
);

// How many account emails (verify and reset together) were queued to one address on one Cambodia day (decision 0090).
// Holds the address's hash only, no user: it outlives an account deletion until the daily cleanup, so deleting an
// account doesn't start its address's count again.
export const accountEmailCounts = sqliteTable(
  "account_email_counts",
  {
    addressHash: text("address_hash").notNull(),
    day: text("day").notNull(),
    queued: integer("queued").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.addressHash, table.day] }),
    check("account_email_counts_queued", sql`${table.queued} >= 1`),
  ],
);
