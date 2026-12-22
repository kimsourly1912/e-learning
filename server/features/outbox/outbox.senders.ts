import { blob } from "hub:blob";
import { useRuntimeConfig } from "nitropack/runtime";
import { logInfo } from "#server/utils/log";
import { getBinding } from "#server/utils/platform";
import type { EmailPayload, OutboxSenders, R2DeletePayload } from "./outbox.types";

// The real senders, used by the Worker (after-commit delivery and the outbox:deliver task).
// Tests pass fakes to deliverOutbox instead, so this file is never loaded in tests.
// Email goes through Cloudflare Email Sending, the `EMAIL` send_email binding (decision 0014).

/** The structured send() of a send_email binding (developers.cloudflare.com/email-service/api/send-emails/workers-api). */
interface SendEmailBinding {
  send: (message: {
    from: string | { email: string; name: string };
    to: string;
    subject: string;
    text?: string;
    html?: string;
  }) => Promise<{ messageId: string }>;
}

function emailErrorCode(error: unknown) {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" && /^E_[A-Z_]+$/.test(code) ? `EMAIL_SEND_FAILED ${code}` : "EMAIL_SEND_FAILED";
}

export interface CreateSendersOptions {
  /** True only under `nuxt dev`. */
  dev: boolean;
}

export function createOutboxSenders(options: CreateSendersOptions): OutboxSenders {
  const { dev } = options;

  async function email(payload: EmailPayload) {
    if (dev) {
      // Dev only: print the mail so links can be clicked locally. Never in staging or production.
      logInfo({ message: "dev email", fields: { to: payload.to, subject: payload.subject, text: payload.text } });
      return;
    }
    const binding = getBinding<SendEmailBinding>("EMAIL");
    const from = useRuntimeConfig().emailFrom;
    // A missing binding or sender fails the delivery: the message stays pending and is retried, and its
    // one-time link never ends up in a log.
    if (!binding) throw new Error("EMAIL_BINDING_MISSING");
    if (!from) throw new Error("EMAIL_FROM_MISSING");
    try {
      await binding.send({
        from: { email: from, name: "E-learning" },
        to: payload.to,
        subject: payload.subject,
        text: payload.text,
        html: payload.html,
      });
    } catch (error) {
      // Keep only Email Service's error code (E_...): its message may name the recipient, and it would end
      // up in outbox_messages.last_error and the logs. No cause attached, for the same reason.
      // eslint-disable-next-line preserve-caught-error
      throw new Error(emailErrorCode(error));
    }
  }

  async function r2Delete(payload: R2DeletePayload) {
    await blob.del(payload.key);
  }

  return { email, r2Delete };
}
