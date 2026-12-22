import { defineEventHandler, getRequestHeader, setResponseHeader, toWebRequest } from "h3";
import { VISITOR } from "#server/auth/actor";
import { POLICIES } from "#server/auth/policies";
import type { PolicyCheck } from "#server/auth/policies";
import {
  checkCourseFile,
  COURSE_CHECK_MAX_BYTES,
  courseCheckContentType,
  courseCheckDeclaredTooLarge,
  courseCheckTooLarge,
} from "#server/features/lesson-format";
import { isAppError } from "#server/utils/errors";
import { logError } from "#server/utils/log";
import { readLimitedBody } from "#server/utils/request-body";
import { sendApiError } from "#server/utils/send-api-error";

// POST /api/course-format/v1/check (M19, decision 0056): anyone, no account, sends a course file (.zip, course/v1) and
// gets every problem an import would refuse it for. Plain HTTP and JSON so curl and any AI agent can call it. Before
// this handler: the origin check lets this exact path through (it stores nothing and reads no cookie) and
// RATE_LIMIT_COURSE_FORMAT allows 5 calls a minute per IP, refusing all calls when the limiter is missing (each call
// unpacks a zip and checks up to 200 lesson files). No CORS headers: other sites' pages can't read the answer.

const policy: PolicyCheck = POLICIES["courseFormat.check"];

export default defineEventHandler(async (event) => {
  // The session is never read: the policy is asked for a visitor, so the answer is the same for everyone.
  if (policy(VISITOR) !== "allow") return sendApiError({ event, status: 403, code: "FORBIDDEN", message: "Not allowed" });

  const refuse = (error: { status: number; code: string; message: string }) =>
    sendApiError({ event, status: error.status, code: error.code, message: error.message });
  const type = courseCheckContentType(getRequestHeader(event, "content-type"));
  if (!type.ok) return refuse(type);
  if (courseCheckDeclaredTooLarge(getRequestHeader(event, "content-length"))) return refuse(courseCheckTooLarge());
  const bytes = await readLimitedBody({ body: toWebRequest(event).body, maxBytes: COURSE_CHECK_MAX_BYTES });
  if (bytes === "too_large") return refuse(courseCheckTooLarge());

  try {
    const result = await checkCourseFile({ bytes });
    setResponseHeader(event, "content-type", "application/json");
    setResponseHeader(event, "cache-control", "no-store");
    return JSON.stringify(result);
  } catch (error) {
    if (isAppError(error) && error.status < 500) return refuse(error);
    logError({ message: "course format check failed", error, fields: { requestId: event.context.requestId } });
    return sendApiError({ event, status: 500, code: "INTERNAL", message: "Internal error" });
  }
});
