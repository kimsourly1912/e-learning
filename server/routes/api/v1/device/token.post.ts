import { db } from "hub:db";
import { defineEventHandler, getRequestURL, toWebRequest } from "h3";
import { handleDeviceToken } from "#server/http/device-api";
import { sendCourseApiResponse } from "#server/http/send";

// POST /api/v1/device/token (M26, decision 0066). Everything is in server/http/device-api.ts; this file only hands the
// request over. Middleware has already set the request id, let this exact path through the origin check and applied
// RATE_LIMIT_RPC's 300 a minute per IP, failing closed. The session cookie is never read here.

export default defineEventHandler(async (event) => {
  const request = toWebRequest(event);
  const response = await handleDeviceToken({
    db,
    requestId: event.context.requestId,
    now: Date.now(),
    url: getRequestURL(event),
    headers: request.headers,
    body: request.body,
  });
  return sendCourseApiResponse({ event, response });
});
