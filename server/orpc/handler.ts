import { RPCHandler } from "@orpc/server/fetch";
import type { AnyRouter } from "@orpc/server";
import type { Policies } from "#server/auth/policies";
import type { RpcContext } from "./context";
import { toClientError } from "./errors";
import { enforcePolicy } from "./policy";

export interface CreateRpcHandlerOptions {
  router: AnyRouter;
  policies: Policies;
}

/**
 * The RPC handler: for every call, first the policy (default deny), then the procedure
 * (its middlewares, input validation, handler), with every error mapped by toClientError.
 * Policy lives here, not in a per-procedure middleware, so no procedure can skip it.
 * Tests build a handler for a test router with this same function.
 */
export function createRpcHandler(options: CreateRpcHandlerOptions) {
  const { router, policies } = options;
  return new RPCHandler<RpcContext>(router, {
    clientInterceptors: [
      async ({ next, context, path, procedure }) => {
        try {
          enforcePolicy({ policies, meta: procedure["~orpc"].meta, actor: context.actor, path, requestId: context.requestId });
          return await next();
        } catch (error) {
          throw toClientError({ error, requestId: context.requestId, path });
        }
      },
    ],
  });
}
