import { createError, defineEventHandler, getRequestHeader, getRequestHost } from "h3";
import { isAllowedOrigin } from "#server/utils/origin";

// Refuses writes from other sites (see isAllowedOrigin). Runs for every route, the API included.
export default defineEventHandler((event) => {
  const allowed = isAllowedOrigin({
    method: event.method,
    origin: getRequestHeader(event, "origin"),
    host: getRequestHost(event),
  });
  if (!allowed) throw createError({ statusCode: 403, statusMessage: "Forbidden" });
});
