import { db } from "hub:db";
import type { H3Event } from "h3";
import { useRuntimeConfig } from "nitropack/runtime";
import { deliverOutbox, queueAccountEmail } from "#server/features/outbox";
import { createOutboxSenders } from "#server/features/outbox/outbox.senders";
import { logError } from "#server/utils/log";
import { getBinding } from "#server/utils/platform";
import { ACCOUNT_LIMIT_BINDING, checkAccountSignIn } from "#server/utils/rate-limit";
import type { RateLimitBinding } from "#server/utils/rate-limit";
import { actorFromHeaders } from "./actor";
import type { Actor } from "./actor";
import { createAuth } from "./auth";
import type { Auth, QueueEmailOptions } from "./auth";
import { authRequestScope } from "./request-scope";

// The Worker's one Better Auth instance, built on first use from runtime config (Worker vars and secrets).
// Worker-only: it loads hub:db and the real senders, so tests use createAuth directly instead.

const DEV_SECRET = "dev-only-better-auth-secret-not-for-any-deployed-worker";
// Cloudflare's published Turnstile test secret: always passes. Used only under `nuxt dev`.
const DEV_TURNSTILE_SECRET = "1x0000000000000000000000000000000AA";

/** The Turnstile secret, for Better Auth's endpoints and our own procedures. Empty outside dev when it isn't set. */
export function turnstileSecret(event: H3Event) {
  return useRuntimeConfig(event).turnstileSecretKey || (import.meta.dev ? DEV_TURNSTILE_SECRET : "");
}

/** The server's own secret: Better Auth's, and the key of the IP hashes on device grants (M26). */
export function authSecret(event: H3Event) {
  const secret = useRuntimeConfig(event).betterAuthSecret || (import.meta.dev ? DEV_SECRET : "");
  // Fail closed: a deployed Worker without its secret must not sign anyone in with a guessable key.
  if (secret.length < 32) throw new Error("NUXT_BETTER_AUTH_SECRET is missing or shorter than 32 characters");
  return secret;
}

const outboxSenders = createOutboxSenders({ dev: import.meta.dev });
let instance: Auth | undefined;

async function queueEmail(options: QueueEmailOptions) {
  const { payload, alongside } = options;
  const now = Date.now();
  const id = await queueAccountEmail({ db, payload, now, alongside });
  if (id === null) return;

  // Inside the auth route: send now, after the response. Otherwise outbox:deliver sends it within 5 minutes.
  const scope = authRequestScope.getStore();
  if (!scope) return;
  const delivery = deliverOutbox({ db, senders: outboxSenders, now, ids: [id] }).catch((error: unknown) => {
    logError({ message: "after-commit outbox delivery failed", error, fields: { requestId: scope.requestId } });
  });
  scope.waitUntil(delivery);
}

/** RATE_LIMIT_ACCOUNT, failing closed: a missing or failing limiter refuses password sign-ins. */
function accountSignInLimit(emailHash: string) {
  return checkAccountSignIn({
    limiter: getBinding<RateLimitBinding>(ACCOUNT_LIMIT_BINDING),
    emailHash,
    dev: import.meta.dev,
    onProblem: (problem, error) => {
      logError({
        message: `rate limiter ${problem}`,
        error: error ?? new Error(`${ACCOUNT_LIMIT_BINDING} not bound`),
        fields: { requestId: authRequestScope.getStore()?.requestId, binding: ACCOUNT_LIMIT_BINDING },
      });
    },
  });
}

export function getAuth(event: H3Event): Auth {
  if (instance) return instance;
  const config = useRuntimeConfig(event);
  const dev = import.meta.dev;

  const google = config.googleClientId && config.googleClientSecret
    ? { clientId: config.googleClientId, clientSecret: config.googleClientSecret }
    : undefined;

  instance = createAuth({
    db,
    secret: authSecret(event),
    baseURL: config.public.siteUrl,
    google,
    turnstileSecretKey: turnstileSecret(event),
    dev,
    allowAdminPassword: import.meta.dev,
    accountSignInLimit,
    queueEmail,
  });
  return instance;
}

/** The request's actor, read from the session cookie once per request and kept on the event. */
export async function getActor(event: H3Event): Promise<Actor> {
  if (event.context.actor) return event.context.actor;
  const actor = await actorFromHeaders({ auth: getAuth(event), headers: event.headers, now: Date.now() });
  event.context.actor = actor;
  return actor;
}
