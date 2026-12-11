import { db } from "hub:db";
import { defineEventHandler, setResponseStatus, toWebRequest } from "h3";
import { getActor } from "#server/auth/actor";
import { POLICIES } from "#server/auth/policies";
import { createOutboxSenders } from "#server/features/outbox/outbox.senders";
import { createRpcHandler } from "#server/orpc/handler";
import { router } from "#server/orpc/router";

const handler = createRpcHandler({ router, policies: POLICIES });
const outboxSenders = createOutboxSenders({ dev: import.meta.dev });

// The API. Middleware has already set the request id, checked the origin and the rate limit.
export default defineEventHandler(async (event) => {
  const { matched, response } = await handler.handle(toWebRequest(event), {
    prefix: "/rpc",
    context: {
      requestId: event.context.requestId,
      actor: await getActor(event),
      db,
      outboxSenders,
      waitUntil: (promise) => event.waitUntil(promise),
    },
  });
  if (matched) return response;
  setResponseStatus(event, 404);
  return { code: "NOT_FOUND" };
});
