import { implement } from "@orpc/server";
import { contract } from "#shared/contracts";
import type { RpcContext } from "./context";

/**
 * Feature procedure files build from this: `os.<feature>.<name>.handler(...)`.
 * Input and output schemas and the policy name come from the contract in shared/contracts.
 * The policy itself is enforced by the RPC handler (server/orpc/handler.ts) for every call.
 */
export const os = implement(contract).$context<RpcContext>();
