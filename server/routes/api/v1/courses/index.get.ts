import { db } from "hub:db";
import { defineEventHandler, getRequestURL, toWebRequest } from "h3";
import { getAuth } from "#server/auth/instance";
import { handleCourseList } from "#server/http/course-api";
import { sendCourseApiResponse } from "#server/http/send";

// GET /api/v1/courses (decision 0073). Everything is in server/http/course-api.ts; this file only hands the request over.
// Middleware has already set the request id and applied RATE_LIMIT_API (20 a minute per IP, failing closed). A GET needs no
// origin exemption. The session cookie is never read here.

export default defineEventHandler(async (event) => {
  const response = await handleCourseList({
    auth: getAuth(event),
    db,
    requestId: event.context.requestId,
    url: getRequestURL(event),
    headers: toWebRequest(event).headers,
    body: null,
  });
  return sendCourseApiResponse({ event, response });
});
