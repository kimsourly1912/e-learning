import { courseCheckContentType, courseCheckDeclaredTooLarge, courseCheckTooLarge, COURSE_CHECK_MAX_BYTES } from "#server/features/lesson-format";
import { deliverOutbox } from "#server/features/outbox";
import type { OutboxSenders } from "#server/features/outbox";
import { apiErrorBody } from "#server/utils/api-error";
import type { Db } from "#server/utils/db";
import { isAppError } from "#server/utils/errors";
import { logError } from "#server/utils/log";
import { readLimitedBody } from "#server/utils/request-body";

// What the plain HTTP API's handlers (server/http/course-api.ts and device-api.ts) share: JSON answers that nothing
// caches, errors in the app's format, the course body (JSON or .zip, and its size limit) and the outbox after a save. No CORS headers.

/** Where the author opens a draft (app/pages/author/courses/[id]). */
export function courseEditPath(courseId: string) {
  return `/author/courses/${courseId}`;
}

export interface ApiResponse {
  status: number;
  headers: Record<string, string>;
  body: unknown;
}

/** What every handler knows about its request. */
export interface ApiRequest {
  requestId: string;
  /** The request URL (path and query). */
  url: URL;
  headers: Headers;
  body: ReadableStream<Uint8Array> | null;
}

const JSON_HEADERS = { "content-type": "application/json", "cache-control": "no-store" };

export function respond(options: { status: number; body: unknown; headers?: Record<string, string> }): ApiResponse {
  const { status, body, headers = {} } = options;
  return { status, headers: { ...JSON_HEADERS, ...headers }, body };
}

interface ErrorOptions {
  api: ApiRequest;
  status: number;
  code: string;
  message: string;
  data?: Record<string, unknown>;
  headers?: Record<string, string>;
}

export function errorResponse(options: ErrorOptions): ApiResponse {
  const { api, status, code, message, data, headers } = options;
  const body = apiErrorBody({ status, code, message, data, path: api.url.pathname, requestId: api.requestId });
  return respond({ status, body, headers });
}

export interface CourseBody {
  /** json: { course, lessons, images }, for packCourseJson. zip: the course file itself. */
  kind: "json" | "zip";
  bytes: Uint8Array;
}

function courseBodyKind(contentType: string | null): CourseBody["kind"] | null {
  if ((contentType ?? "").split(";")[0]!.trim().toLowerCase() === "application/json") return "json";
  return courseCheckContentType(contentType).ok ? "zip" : null;
}

/** A course sent as JSON or as a .zip: the type first, then at most 10 MB, checked before and while reading. */
export async function courseBody(api: ApiRequest): Promise<CourseBody | ApiResponse> {
  const kind = courseBodyKind(api.headers.get("content-type"));
  if (!kind) {
    const typeMessage = "Send the course as application/json, or the course file (.zip) as application/zip";
    return errorResponse({ api, status: 415, code: "UNSUPPORTED_MEDIA_TYPE", message: typeMessage });
  }
  const { status, code, message } = courseCheckTooLarge();
  if (courseCheckDeclaredTooLarge(api.headers.get("content-length"))) return errorResponse({ api, status, code, message });
  const bytes = await readLimitedBody({ body: api.body, maxBytes: COURSE_CHECK_MAX_BYTES });
  return bytes === "too_large" ? errorResponse({ api, status, code, message }) : { kind, bytes };
}

export interface AfterCommitOptions {
  db: Db;
  outboxSenders: OutboxSenders;
  requestId: string;
  /** Keeps the Worker alive for work after the response (the R2 deletes a replace queued). */
  waitUntil: (promise: Promise<unknown>) => void;
}

export function afterCommit(options: AfterCommitOptions) {
  const { db, outboxSenders, requestId, waitUntil } = options;
  return (ids: string[]) => {
    if (ids.length === 0) return;
    const delivery = deliverOutbox({ db, senders: outboxSenders, now: Date.now(), ids }).catch((error: unknown) => {
      logError({ message: "after-commit outbox delivery failed", error, fields: { requestId } });
    });
    waitUntil(delivery);
  };
}

/**
 * A service error in the app's format. Only a file's problems travel as data: a VERSION_CONFLICT never carries the
 * current version here, so an agent can't retry blindly: it lists the courses and sees if a person edited (decision 0073).
 * `caller` names the key or grant in the log by its id only, never the header or the secret.
 */
export function serviceError(options: { api: ApiRequest; error: unknown; caller?: { keyId: string } | { grantId: string } }): ApiResponse {
  const { api, error, caller } = options;
  if (isAppError(error) && error.status < 500) {
    const data = error.code === "COURSE_FILE_INVALID" ? error.data : undefined;
    return errorResponse({ api, status: error.status, code: error.code, message: error.message, data });
  }
  logError({ message: "course API call failed", error, fields: { requestId: api.requestId, ...caller } });
  return errorResponse({ api, status: 500, code: "INTERNAL", message: "Internal error" });
}
