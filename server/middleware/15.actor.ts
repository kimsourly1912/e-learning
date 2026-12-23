import { defineEventHandler } from "h3";
import { sendApiError } from "#server/utils/send-api-error";
import { logError } from "#server/utils/log";

// Reads the session cookie into the actor once, for API calls: the rate limit keys signed-in calls by user,
// and the RPC route passes the same actor to every procedure. Pages and auth routes don't need it here.
export default defineEventHandler(async (event) => {
  if (!event.path.startsWith("/rpc/")) return;
  try {
    // Loaded here, not at the top: middleware files run at every Worker start (0079).
    const { getActor } = await import("#server/auth/instance");
    await getActor(event);
  } catch (error) {
    logError({ message: "session read failed", error, fields: { requestId: event.context.requestId } });
    return sendApiError({ event, status: 500, code: "INTERNAL", message: "Internal error" });
  }
});
