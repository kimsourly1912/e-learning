import { db } from "hub:db";
import { defineEventHandler, getRequestURL, toWebRequest } from "h3";
import { getAuth } from "#server/auth/instance";
import { createOutboxSenders } from "#server/features/outbox/outbox.senders";
import { handleCourseReplace } from "#server/http/course-api";
import { sendCourseApiResponse } from "#server/http/send";
import { createBlobFileStore } from "#server/utils/blob-file-store";

// POST /api/v1/courses/replace (M22, decision 0058). Everything is in server/http/course-api.ts; this file only hands
// the request over. Middleware has already set the request id, let this exact path through the origin check and applied
// RATE_LIMIT_API (20 a minute per IP, failing closed). The session cookie is never read here.

const outboxSenders = createOutboxSenders({ dev: import.meta.dev });
const files = createBlobFileStore();

export default defineEventHandler(async (event) => {
  const request = toWebRequest(event);
  const response = await handleCourseReplace({
    auth: getAuth(event),
    db,
    files,
    outboxSenders,
    requestId: event.context.requestId,
    now: Date.now(),
    waitUntil: (promise) => event.waitUntil(promise),
    url: getRequestURL(event),
    headers: request.headers,
    body: request.body,
  });
  return sendCourseApiResponse({ event, response });
});
