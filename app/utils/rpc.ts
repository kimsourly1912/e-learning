import { createORPCClient, ORPCError } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import { inferRPCMethodFromContractRouter } from "@orpc/contract";
import type { ContractRouterClient } from "@orpc/contract";
import type { H3Event } from "h3";
import { contract } from "#shared/contracts";

// The typed API client. Procedures the contract marks as GET (the public catalog reads) are sent as GET; every
// other call is a POST. Same origin, so the session cookie goes with every call.
// In the browser there is one client. During server rendering (home, catalog and course pages) each request gets
// its own client that calls the API inside the Worker through Nitro's event.fetch, with the page request's
// headers, so it passes the same middleware (rate limit, actor) as a browser call.

type RpcClient = ContractRouterClient<typeof contract>;

const method = inferRPCMethodFromContractRouter(contract);
let browserClient: RpcClient | undefined;
const serverClients = new WeakMap<H3Event, RpcClient>();

/**
 * Nitro's event.fetch stays inside the Worker only for a path (a full URL or a Request object goes out to the
 * network), so this passes the path and the parts of the Request. Only GET calls happen while rendering: a POST
 * would need an Origin header, and server-rendered pages only read.
 */
function inWorkerFetch(event: H3Event) {
  return async (request: Request) => {
    if (request.method !== "GET") throw new Error(`Server rendering may only call GET procedures, not ${request.method}`);
    const url = new URL(request.url);
    // event.fetch spreads these over the page request's headers, so they must be a plain object, not Headers.
    const headers = Object.fromEntries(request.headers.entries());
    return event.fetch(`${url.pathname}${url.search}`, { method: "GET", headers });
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
      client = createClient(new RPCLink({ url: `${origin}/rpc`, method, fetch: inWorkerFetch(event) }));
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
