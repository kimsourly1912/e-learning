import type { Actor } from "#server/auth/actor";

// Values Worker middleware puts on every request (server/middleware).
declare module "h3" {
  interface H3EventContext {
    /** Set by 00.request-id; sent back as x-request-id and carried by every error. */
    requestId: string;
    /** Set by 15.actor on API requests (from the session cookie only), read once per request. */
    actor?: Actor;
  }
}

export {};
