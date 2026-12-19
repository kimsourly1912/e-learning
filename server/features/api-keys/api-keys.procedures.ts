import { os } from "#server/orpc/base";
import type { RpcContext } from "#server/orpc/context";
import { createApiKey, listApiKeys, revokeApiKey } from "./api-keys.service";
import type { ApiKeyContext } from "./api-keys.service";

// API keys (M22): the author's own keys. Each procedure's policy (author) is applied by the RPC handler first.

function keyContext(context: RpcContext): ApiKeyContext {
  return { db: context.db, actor: context.actor, requestId: context.requestId, now: Date.now() };
}

export const apiKeyProcedures = {
  list: os.apiKey.list.handler(async ({ context }) => listApiKeys(keyContext(context))),
  create: os.apiKey.create.handler(async ({ context, input }) =>
    createApiKey({ ...keyContext(context), auth: context.auth, input })),
  revoke: os.apiKey.revoke.handler(async ({ context, input }) => revokeApiKey({ ...keyContext(context), input })),
};
