import { defineEventHandler, getRequestHeader, getRequestHost } from "h3";
import { sendApiError } from "#server/utils/send-api-error";
import { isAllowedOrigin } from "#server/utils/origin";

// Refuses writes from other sites (see isAllowedOrigin). Runs for every route, the API and auth included.
export default defineEventHandler((event) => {
  const allowed = isAllowedOrigin({
    method: event.method,
    origin: getRequestHeader(event, "origin"),
    host: getRequestHost(event),
  });
  if (!allowed) return sendApiError(event, { status: 403, code: "FORBIDDEN", message: "Request origin not allowed" });
});
