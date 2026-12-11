import { blob } from "hub:blob";
import { logInfo } from "#server/utils/log";
import type { OutboxSenders } from "./outbox.types";

// The real senders, used by the Worker (after-commit delivery and the outbox:deliver task).
// Tests pass fakes to deliverOutbox instead, so this file is never loaded in tests.

export interface CreateSendersOptions {
  /** True only under `nuxt dev`. */
  dev: boolean;
}

export function createOutboxSenders(options: CreateSendersOptions): OutboxSenders {
  const { dev } = options;

  async function email(payload: Parameters<OutboxSenders["email"]>[0]) {
    if (dev) {
      // Dev only: print the mail so links can be clicked locally. Never in staging or production.
      logInfo("dev email", { to: payload.to, subject: payload.subject, text: payload.text });
      return;
    }
    // M3 picks the email provider. Until then delivery fails, the message stays pending and is
    // retried, and its one-time link never ends up in a log.
    throw new Error("EMAIL_SENDER_NOT_CONFIGURED");
  }

  async function r2Delete(payload: Parameters<OutboxSenders["r2Delete"]>[0]) {
    await blob.del(payload.key);
  }

  return { email, r2Delete };
}
