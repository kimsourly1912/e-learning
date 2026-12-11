import { db } from "hub:db";
import { defineEventHandler, toWebRequest } from "h3";
import { getActor } from "#server/auth/instance";
import { POLICIES } from "#server/auth/policies";
import { createOutboxSenders } from "#server/features/outbox/outbox.senders";
import { createRpcHandler } from "#server/orpc/handler";
import { router } from "#server/orpc/router";
import { createBlobFileStore } from "#server/utils/blob-file-store";
import { sendApiError } from "#server/utils/send-api-error";

const handler = createRpcHandler({ router, policies: POLICIES });
const outboxSenders = createOutboxSenders({ dev: import.meta.dev });
const files = createBlobFileStore();

// The API. Middleware has already set the request id, checked the origin, read the actor from the
// session cookie and applied the rate limit.
export default defineEventHandler(async (event) => {
  const { matched, response } = await handler.handle(toWebRequest(event), {
    prefix: "/rpc",
    context: {
      requestId: event.context.requestId,
      actor: await getActor(event),
      db,
      outboxSenders,
      files,
      waitUntil: (promise) => event.waitUntil(promise),
    },
  });
  if (matched) return response;
  return sendApiError(event, { status: 404, code: "NOT_FOUND", message: "No such procedure" });
});
