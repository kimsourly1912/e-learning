import * as v from "valibot";
import { apiKeyActor } from "#server/auth/api-key-actor";
import type { ApiKeyActor } from "#server/auth/actor";
import type { Auth } from "#server/auth/auth";
import { POLICIES } from "#server/auth/policies";
import type { PolicyCheck } from "#server/auth/policies";
import { importCourse, replaceCourseFromFile } from "#server/features/courses";
import { courseCheckContentType, courseCheckDeclaredTooLarge, courseCheckTooLarge, COURSE_CHECK_MAX_BYTES } from "#server/features/lesson-format";
import { deliverOutbox } from "#server/features/outbox";
import type { OutboxSenders } from "#server/features/outbox";
import { apiErrorBody } from "#server/utils/api-error";
import type { Db } from "#server/utils/db";
import { isAppError } from "#server/utils/errors";
import type { FileStore } from "#server/utils/file-store";
import { logError } from "#server/utils/log";
import { readLimitedBody } from "#server/utils/request-body";
import { expectedVersionSchema, idSchema } from "#shared/courses";

// The course import API for AI agents (M22, decision 0058): POST /api/v1/courses/import and /api/v1/courses/replace.
// Plain HTTP and JSON so curl and any agent can call it; the route files (server/routes/api/v1/courses/) only hand the
// request over. Before this runs, middleware has set the request id, let these exact paths through the origin check
// (a cookie is never read here, and another site's page can't send an Authorization header without a CORS preflight,
// which nothing answers) and applied RATE_LIMIT_API: 20 calls a minute per IP, refusing all calls when the limiter is
// missing. Then, in this order:
//   Bearer key from Authorization -> the plugin's verify (hash, expiry, 30 calls an hour per key) -> the key actor (the
//   owner's user row read again) -> the route's policy (exact scope, still the author) -> application/zip up to 10 MB
//   -> the same service the app uses.
// Errors use the app's format ({ code, status, message, data: { requestId } }). No CORS headers; nothing is cached.
// Logs name the key by its id only, never the header or the key.

/** Where the author opens a draft (app/pages/author/courses/[id]). */
export function courseEditPath(courseId: string) {
  return `/author/courses/${courseId}`;
}

/** One message for a missing, wrong, cut, expired or revoked key, so a caller learns nothing about which. */
export const API_KEY_INVALID_MESSAGE = "The API key is missing, wrong, expired or revoked. Ask the author for a new key.";

export interface CourseApiResponse {
  status: number;
  headers: Record<string, string>;
  body: unknown;
}

export interface CourseApiOptions {
  auth: Auth;
  db: Db;
  files: FileStore;
  outboxSenders: OutboxSenders;
  requestId: string;
  now: number;
  /** Keeps the Worker alive for work after the response (the R2 deletes a replace queued). */
  waitUntil: (promise: Promise<unknown>) => void;
  /** The request URL (path and query). */
  url: URL;
  headers: Headers;
  body: ReadableStream<Uint8Array> | null;
}

const JSON_HEADERS = { "content-type": "application/json", "cache-control": "no-store" };

function respond(options: { status: number; body: unknown; headers?: Record<string, string> }): CourseApiResponse {
  const { status, body, headers = {} } = options;
  return { status, headers: { ...JSON_HEADERS, ...headers }, body };
}

interface ErrorOptions {
  api: CourseApiOptions;
  status: number;
  code: string;
  message: string;
  data?: Record<string, unknown>;
  headers?: Record<string, string>;
}

function errorResponse(options: ErrorOptions): CourseApiResponse {
  const { api, status, code, message, data, headers } = options;
  const body = apiErrorBody({ status, code, message, data, path: api.url.pathname, requestId: api.requestId });
  return respond({ status, body, headers });
}

/** The key actor allowed by this route's policy, or the refusal (401, 403 or 429). */
async function allowedKeyActor(options: { api: CourseApiOptions; policy: PolicyCheck }): Promise<ApiKeyActor | CourseApiResponse> {
  const { api, policy } = options;
  const result = await apiKeyActor({ auth: api.auth, db: api.db, authorization: api.headers.get("authorization") });
  if (!result.ok && result.reason === "rate_limited") {
    return errorResponse({
      api,
      status: 429,
      code: "RATE_LIMITED",
      message: "This API key made too many calls. Try again later.",
      headers: { "retry-after": String(result.retryAfterSeconds) },
    });
  }
  if (!result.ok) return errorResponse({ api, status: 401, code: "API_KEY_INVALID", message: API_KEY_INVALID_MESSAGE });
  if (policy(result.actor) !== "allow") {
    return errorResponse({ api, status: 403, code: "FORBIDDEN", message: "This API key can't do that, or its owner is no longer the author." });
  }
  return result.actor;
}

/** The course file from the body: application/zip, at most 10 MB, checked before and while reading. */
async function zipBody(api: CourseApiOptions): Promise<Uint8Array | CourseApiResponse> {
  const type = courseCheckContentType(api.headers.get("content-type"));
  if (!type.ok) return errorResponse({ api, status: type.status, code: type.code, message: type.message });
  if (courseCheckDeclaredTooLarge(api.headers.get("content-length"))) {
    const tooLarge = courseCheckTooLarge();
    return errorResponse({ api, status: tooLarge.status, code: tooLarge.code, message: tooLarge.message });
  }
  const bytes = await readLimitedBody({ body: api.body, maxBytes: COURSE_CHECK_MAX_BYTES });
  if (bytes === "too_large") {
    const tooLarge = courseCheckTooLarge();
    return errorResponse({ api, status: tooLarge.status, code: tooLarge.code, message: tooLarge.message });
  }
  return bytes;
}

function afterCommit(api: CourseApiOptions) {
  return (ids: string[]) => {
    if (ids.length === 0) return;
    const delivery = deliverOutbox({ db: api.db, senders: api.outboxSenders, now: Date.now(), ids }).catch((error: unknown) => {
      logError({ message: "after-commit outbox delivery failed", error, fields: { requestId: api.requestId } });
    });
    api.waitUntil(delivery);
  };
}

/**
 * A service error in the app's format. Only a file's problems travel as data: a VERSION_CONFLICT never carries the
 * current version here, so an agent can't retry with a version it never read (it stops and asks, decision 0058).
 */
function serviceError(options: { api: CourseApiOptions; error: unknown; actor: ApiKeyActor }): CourseApiResponse {
  const { api, error, actor } = options;
  if (isAppError(error) && error.status < 500) {
    const data = error.code === "COURSE_FILE_INVALID" ? error.data : undefined;
    return errorResponse({ api, status: error.status, code: error.code, message: error.message, data });
  }
  logError({ message: "course API call failed", error, fields: { requestId: api.requestId, keyId: actor.keyId } });
  return errorResponse({ api, status: 500, code: "INTERNAL", message: "Internal error" });
}

/** POST /api/v1/courses/import: the file becomes a brand-new draft. 201 { courseId, version, editUrl, notes }. */
export async function handleCourseImport(api: CourseApiOptions): Promise<CourseApiResponse> {
  const actor = await allowedKeyActor({ api, policy: POLICIES["api.course.import"] });
  if (!("kind" in actor)) return actor;
  const bytes = await zipBody(api);
  if (!(bytes instanceof Uint8Array)) return bytes;

  try {
    const result = await importCourse({
      db: api.db,
      actorId: actor.userId,
      requestId: api.requestId,
      now: api.now,
      afterCommit: afterCommit(api),
      files: api.files,
      bytes,
      keyId: actor.keyId,
    });
    return respond({
      status: 201,
      body: { courseId: result.courseId, version: result.version, editUrl: courseEditPath(result.courseId), notes: result.notes },
    });
  } catch (error) {
    return serviceError({ api, error, actor });
  }
}

const replaceQuerySchema = v.object({
  courseId: idSchema,
  expectedVersion: v.pipe(v.string(), v.regex(/^\d{1,9}$/), v.transform(Number), expectedVersionSchema),
});

/**
 * POST /api/v1/courses/replace?courseId=<id>&expectedVersion=<n>: the file replaces that draft, which keeps its id. On a
 * course that has left draft it is written to the course's private update (started if none is open; M23, decision
 * 0059); learners see nothing until the author publishes it, which a key can never do. expectedVersion is the update's
 * version when one is open, else the course's. 200 { courseId, version, notes }. 409 VERSION_CONFLICT (without the
 * current version).
 */
export async function handleCourseReplace(api: CourseApiOptions): Promise<CourseApiResponse> {
  const actor = await allowedKeyActor({ api, policy: POLICIES["api.course.replace"] });
  if (!("kind" in actor)) return actor;
  const query = v.safeParse(replaceQuerySchema, {
    courseId: api.url.searchParams.get("courseId") ?? undefined,
    expectedVersion: api.url.searchParams.get("expectedVersion") ?? undefined,
  });
  if (!query.success) {
    return errorResponse({
      api,
      status: 400,
      code: "VALIDATION_FAILED",
      message: "Send courseId (the draft's id) and expectedVersion (its version from the last answer) in the query.",
    });
  }
  const bytes = await zipBody(api);
  if (!(bytes instanceof Uint8Array)) return bytes;

  try {
    const result = await replaceCourseFromFile({
      db: api.db,
      actorId: actor.userId,
      requestId: api.requestId,
      now: api.now,
      afterCommit: afterCommit(api),
      files: api.files,
      bytes,
      keyId: actor.keyId,
      courseId: query.output.courseId,
      expectedVersion: query.output.expectedVersion,
    });
    return respond({ status: 200, body: { courseId: result.courseId, version: result.version, notes: result.notes } });
  } catch (error) {
    return serviceError({ api, error, actor });
  }
}
