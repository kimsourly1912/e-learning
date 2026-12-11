import * as v from "valibot";

// What one outbox message carries. The kinds match the CHECK on outbox_messages.kind.
// Payloads are parsed again on delivery, so a bad row fails loudly instead of sending garbage.

export const emailPayloadSchema = v.object({
  to: v.pipe(v.string(), v.email()),
  subject: v.pipe(v.string(), v.minLength(1)),
  text: v.string(),
  html: v.optional(v.string()),
});

export const r2DeletePayloadSchema = v.object({
  key: v.pipe(v.string(), v.minLength(1)),
});

export type EmailPayload = v.InferOutput<typeof emailPayloadSchema>;
export type R2DeletePayload = v.InferOutput<typeof r2DeletePayloadSchema>;

export type OutboxMessage = { kind: "email"; payload: EmailPayload } | { kind: "r2_delete"; payload: R2DeletePayload };

/** How each kind is delivered. Injected, so tests use fakes and the Worker uses real bindings. */
export interface OutboxSenders {
  email: (payload: EmailPayload) => Promise<void>;
  r2Delete: (payload: R2DeletePayload) => Promise<void>;
}

export interface DeliverResult {
  sent: number;
  failed: number;
  skipped: number;
}
