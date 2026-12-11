// Values Worker middleware puts on every request (server/middleware).
declare module "h3" {
  interface H3EventContext {
    /** Set by 00.request-id; sent back as x-request-id and carried by 5xx errors. */
    requestId: string;
  }
}

export {};
