import { createORPCClient, ORPCError } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import { inferRPCMethodFromContractRouter } from "@orpc/contract";
import type { ContractRouterClient } from "@orpc/contract";
import type { H3Event } from "h3";
import { contract } from "#shared/contracts";

// The typed API client. Procedures the contract marks as GET (the public catalog reads) are sent as GET; every
// other call is a POST. Same origin, so the session cookie goes with every call.
// In the browser there is one client. During server rendering (home, catalog and course pages) each request gets
// its own client that calls the API inside the Worker through Nitro's event.fetch, so it passes the same middleware
// (rate limit, actor) as a browser call, always as a visitor (the page is cached for everyone).

type RpcClient = ContractRouterClient<typeof contract>;

const method = inferRPCMethodFromContractRouter(contract);
let browserClient: RpcClient | undefined;
const serverClients = new WeakMap<H3Event, RpcClient>();

/** Nitro's event.fetch, as the in-Worker client calls it: a path and plain init. */
export interface EventFetchInit {
  method: "GET";
  headers: Record<string, string>;
}
export type EventFetch = (path: string, init: EventFetchInit) => Promise<Response>;

/**
 * Empty values for the headers that would make the in-Worker call run as the signed-in user. Public pages are cached for everyone as the
 * visitor view (decision 0023), so the calls made while rendering them must be a visitor's, whatever the page
 * request carried. event.fetch copies the page request's headers first and lets these replace them, so an empty
 * value is how to remove one (h3 1.15 fetchWithEvent; leaving a header out would keep the page's copy).
 */
export const SIGNED_OUT_HEADERS = { cookie: "", authorization: "" } as const;

export interface InWorkerFetchOptions {
  eventFetch: EventFetch;
}

/**
 * The fetch for the server-rendering client. Nitro's event.fetch stays inside the Worker only for a path (a full URL
 * or a Request object goes out to the network), so this passes the path and the parts of the Request. Only GET calls
 * happen while rendering: a POST would need an Origin header, and server-rendered pages only read. The call is
 * always a visitor's (SIGNED_OUT_HEADERS); the client IP still comes from the page request, so the rate limit holds.
 */
export function inWorkerFetch(options: InWorkerFetchOptions) {
  const { eventFetch } = options;
  return async (request: Request) => {
    if (request.method !== "GET") throw new Error(`Server rendering may only call GET procedures, not ${request.method}`);
    const url = new URL(request.url);
    // event.fetch spreads these over the page request's headers, so they must be a plain object, not Headers.
    const headers = { ...Object.fromEntries(request.headers.entries()), ...SIGNED_OUT_HEADERS };
    return eventFetch(`${url.pathname}${url.search}`, { method: "GET", headers });
  };
}

function createClient(link: RPCLink<Record<never, never>>): RpcClient {
  return createORPCClient<RpcClient>(link);
}

export function useRpc(): RpcClient {
  if (import.meta.server) {
    const event = useRequestEvent();
    if (!event) throw new Error("useRpc on the server needs a request");
    let client = serverClients.get(event);
    if (!client) {
      const origin = useRequestURL().origin;
      const fetch = inWorkerFetch({ eventFetch: (path, init) => event.fetch(path, init) });
      client = createClient(new RPCLink({ url: `${origin}/rpc`, method, fetch }));
      serverClients.set(event, client);
    }
    return client;
  }
  browserClient ??= createClient(new RPCLink({ url: `${window.location.origin}/rpc`, method }));
  return browserClient;
}

/** The error code the server sent (for example "VERSION_CONFLICT"), or "UNKNOWN" for anything else. */
export function rpcErrorCode(error: unknown) {
  return error instanceof ORPCError ? String(error.code) : "UNKNOWN";
}

/** The request id the server sent with an error, to quote when reporting a problem. */
export function rpcRequestId(error: unknown) {
  if (!(error instanceof ORPCError)) return undefined;
  const data = error.data as { requestId?: unknown } | undefined;
  return typeof data?.requestId === "string" ? data.requestId : undefined;
}

/** The numbers the server sent with a 409 EXAM_POOL_TOO_SMALL (`size` and `minimum`), or undefined for any other error. */
export function rpcPoolShortfall(error: unknown) {
  if (!(error instanceof ORPCError)) return undefined;
  const data = error.data as { size?: unknown; minimum?: unknown } | undefined;
  return typeof data?.size === "number" && typeof data.minimum === "number" ? { size: data.size, minimum: data.minimum } : undefined;
}

/** The version the server holds, sent with a 409 VERSION_CONFLICT, or undefined for any other error. */
export function rpcCurrentVersion(error: unknown) {
  if (!(error instanceof ORPCError)) return undefined;
  const data = error.data as { currentVersion?: unknown } | undefined;
  return typeof data?.currentVersion === "number" ? data.currentVersion : undefined;
}

/** When the public name may change again, sent with a 409 PUBLIC_NAME_CHANGE_TOO_SOON, or undefined for any other error. */
export function rpcNextNameChangeAt(error: unknown) {
  if (!(error instanceof ORPCError)) return undefined;
  const data = error.data as { nextPublicNameChangeAt?: unknown } | undefined;
  return typeof data?.nextPublicNameChangeAt === "number" ? data.nextPublicNameChangeAt : undefined;
}
