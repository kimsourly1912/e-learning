import { createORPCClient, ORPCError } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import type { ContractRouterClient } from "@orpc/contract";
import type { contract } from "#shared/contracts";

// The typed API client for the browser. Same origin, so the session cookie goes with every call.
// Pages that use it are SPA (settings, lessons, quizzes), so it only runs in the browser.

let client: ContractRouterClient<typeof contract> | undefined;

export function useRpc() {
  if (!client) {
    const link = new RPCLink({ url: `${window.location.origin}/rpc` });
    client = createORPCClient<ContractRouterClient<typeof contract>>(link);
  }
  return client;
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
