import { defineEventHandler, getRequestHeader, getRequestHost } from "h3";
import { sendApiError } from "#server/utils/send-api-error";
import { isAllowedOrigin } from "#server/utils/origin";

// Refuses writes from other sites (see isAllowedOrigin). Runs for every route, the API and auth included, except the
// exact paths in ORIGIN_EXEMPT_POSTS (the public format checks, which store nothing and read no cookie, and the course
// import and device APIs, which read only a key or token from the Authorization header, or save no course).
export default defineEventHandler((event) => {
  const allowed = isAllowedOrigin({
    method: event.method,
    origin: getRequestHeader(event, "origin"),
    host: getRequestHost(event),
    path: event.path,
  });
  if (!allowed) return sendApiError({ event, status: 403, code: "FORBIDDEN", message: "Request origin not allowed" });
});
