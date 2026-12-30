// Public door of the outbox feature. Other code imports from here only.
// outbox.senders.ts is not exported here on purpose: it loads platform bindings, so only the
// Worker entry points (server/orpc, server/tasks) import it directly.
export { deleteOldOutboxMessages, deliverOutbox, hasAccountEmailsLeft, outboxEmailsToStatement, outboxMessageStatement, queueAccountEmail } from "./outbox.service";
export type { DeliverOutboxOptions, OutboxStatementOptions, QueueAccountEmailOptions } from "./outbox.service";
export type { EmailPayload, OutboxMessage, OutboxSenders, R2DeletePayload } from "./outbox.types";
