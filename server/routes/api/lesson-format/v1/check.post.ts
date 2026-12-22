import { defineEventHandler, getRequestHeader, setResponseHeader, toWebRequest } from "h3";
import { VISITOR } from "#server/auth/actor";
import { POLICIES } from "#server/auth/policies";
import type { PolicyCheck } from "#server/auth/policies";
import { CHECK_MAX_BYTES, checkLessonFile, declaredTooLarge, readCheckRequest, tooLarge } from "#server/features/lesson-format";
import { isAppError } from "#server/utils/errors";
import { logError } from "#server/utils/log";
import { readLimitedBody } from "#server/utils/request-body";
import { sendApiError } from "#server/utils/send-api-error";

// POST /api/lesson-format/v1/check (M18, decision 0052): anyone, no account, sends a lesson file and gets every
// problem a save would refuse it for. Plain HTTP and JSON so curl and any AI agent can call it. Before this handler:
// the origin check lets this exact path through (it stores nothing and reads no cookie) and RATE_LIMIT_FORMAT allows
// 20 calls a minute per IP, refusing all calls when the limiter is missing. No CORS headers: other sites' pages
// can't read the answer.

const policy: PolicyCheck = POLICIES["lessonFormat.check"];

export default defineEventHandler(async (event) => {
  // The session is never read: the policy is asked for a visitor, so the answer is the same for everyone.
  if (policy(VISITOR) !== "allow") return sendApiError({ event, status: 403, code: "FORBIDDEN", message: "Not allowed" });

  const refuse = (error: { status: number; code: string; message: string }) =>
    sendApiError({ event, status: error.status, code: error.code, message: error.message });
  if (declaredTooLarge(getRequestHeader(event, "content-length"))) return refuse(tooLarge());
  const bytes = await readLimitedBody({ body: toWebRequest(event).body, maxBytes: CHECK_MAX_BYTES });
  if (bytes === "too_large") return refuse(tooLarge());
  const read = readCheckRequest({ contentType: getRequestHeader(event, "content-type"), bytes });
  if (!read.ok) return refuse(read);

  try {
    const result = await checkLessonFile({ text: read.text });
    setResponseHeader(event, "content-type", "application/json");
    setResponseHeader(event, "cache-control", "no-store");
    return JSON.stringify(result);
  } catch (error) {
    if (isAppError(error) && error.status < 500) return refuse(error);
    logError({ message: "lesson format check failed", error, fields: { requestId: event.context.requestId } });
    return sendApiError({ event, status: 500, code: "INTERNAL", message: "Internal error" });
  }
});
