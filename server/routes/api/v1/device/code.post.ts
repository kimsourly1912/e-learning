import { db } from "hub:db";
import { defineEventHandler, getRequestHeader, getRequestURL, toWebRequest } from "h3";
import { authSecret } from "#server/auth/instance";
import { handleDeviceCode } from "#server/http/device-api";
import { sendCourseApiResponse } from "#server/http/send";

// POST /api/v1/device/code (M26, decision 0066). Everything is in server/http/device-api.ts; this file only hands the
// request over. Middleware has already set the request id, let this exact path through the origin check and applied
// RATE_LIMIT_DEVICE (5 a minute per IP, failing closed). The session cookie is never read here.

export default defineEventHandler(async (event) => {
  const request = toWebRequest(event);
  const response = await handleDeviceCode({
    db,
    requestId: event.context.requestId,
    now: Date.now(),
    url: getRequestURL(event),
    headers: request.headers,
    body: request.body,
    ip: getRequestHeader(event, "cf-connecting-ip") ?? "unknown",
    secret: authSecret(event),
    siteOrigin: useRuntimeConfig(event).public.siteUrl.replace(/\/+$/, ""),
  });
  return sendCourseApiResponse({ event, response });
});
