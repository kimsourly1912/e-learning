import * as v from "valibot";
import { apiKeyActor } from "#server/auth/api-key-actor";
import type { ApiKeyActor } from "#server/auth/actor";
import type { Auth } from "#server/auth/auth";
import { POLICIES } from "#server/auth/policies";
import type { PolicyCheck } from "#server/auth/policies";
import { checkReplaceTarget, importCourse, listCoursePage, packCourseJson, replaceCourseFromFile } from "#server/features/courses";
import type { FetchLink } from "#server/features/courses";
import type { OutboxSenders } from "#server/features/outbox";
import type { Db } from "#server/utils/db";
import type { FileStore } from "#server/utils/file-store";
import { expectedVersionSchema, idSchema } from "#shared/courses";
import { afterCommit, courseBody, courseEditPath, errorResponse, respond, serviceError } from "./api-response";
import type { ApiRequest, ApiResponse } from "./api-response";

// The course API for scripts and AI agents (M22, decision 0058; the list and JSON, decision 0073): GET /api/v1/courses,
// POST /api/v1/courses/import and POST /api/v1/courses/replace.
// Plain HTTP and JSON so curl and any agent can call it; the route files (server/routes/api/v1/courses/) only hand the
// request over. Before this runs, middleware has set the request id, let the two POST paths through the origin check
// (a cookie is never read here, and another site's page can't send an Authorization header without a CORS preflight,
// which nothing answers) and applied RATE_LIMIT_API: 20 calls a minute per IP, refusing all calls when the limiter is
// missing. Then, in this order:
//   Bearer key from Authorization -> the plugin's verify (hash, expiry, 30 calls an hour per key) -> the key actor (the
//   owner's user row read again) -> the route's policy (exact scope, still the author) -> for a POST, the course as JSON
//   or .zip up to 10 MB -> the same service the app uses.
// Errors use the app's format ({ code, status, message, data: { requestId } }). No CORS headers; nothing is cached.
// Logs name the key by its id only, never the header or the key.

/** One message for a missing, wrong, cut, expired or revoked key, so a caller learns nothing about which. */
export const API_KEY_INVALID_MESSAGE = "The API key is missing, wrong, expired or revoked. Ask the author for a new key.";

export interface CourseListApiOptions extends ApiRequest {
  auth: Auth;
  db: Db;
}

export interface CourseApiOptions extends CourseListApiOptions {
  files: FileStore;
  outboxSenders: OutboxSenders;
  now: number;
  /** Keeps the Worker alive for work after the response (the R2 deletes a replace queued). */
  waitUntil: (promise: Promise<unknown>) => void;
  /** Opens the picture links of a course sent as JSON; the Worker's `fetch` when left out. */
  fetchLink?: FetchLink;
}

/** The key actor allowed by this route's policy, or the refusal (401, 403 or 429). */
async function allowedKeyActor(options: { api: CourseListApiOptions; policy: PolicyCheck }): Promise<ApiKeyActor | ApiResponse> {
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

const listQuerySchema = v.object({ after: v.optional(v.pipe(idSchema, v.toLowerCase())) });

/**
 * GET /api/v1/courses?after=<courseId>: the key owner's own courses, newest first, 100 a page, with what a replace must
 * send (decision 0073). Never their content. 200 { courses: [...], nextAfter }.
 */
export async function handleCourseList(api: CourseListApiOptions): Promise<ApiResponse> {
  const actor = await allowedKeyActor({ api, policy: POLICIES["api.course.list"] });
  if (!("kind" in actor)) return actor;
  const query = v.safeParse(listQuerySchema, { after: api.url.searchParams.get("after") ?? undefined });
  if (!query.success) {
    return errorResponse({ api, status: 400, code: "VALIDATION_FAILED", message: "after must be a course id: the nextAfter of the page before." });
  }

  try {
    const { courses, nextAfter } = await listCoursePage({ db: api.db, actorId: actor.userId, after: query.output.after });
    const body = {
      courses: courses.map((course) => ({ ...course, createdAt: new Date(course.createdAt).toISOString(), editUrl: courseEditPath(course.courseId) })),
      nextAfter,
    };
    return respond({ status: 200, body });
  } catch (error) {
    return serviceError({ api, error, caller: { keyId: actor.keyId } });
  }
}

/**
 * POST /api/v1/courses/import: the course, as a .zip or as JSON, becomes a brand-new draft. 201 { courseId, version,
 * updateId: null, editUrl, notes }.
 */
export async function handleCourseImport(api: CourseApiOptions): Promise<ApiResponse> {
  const actor = await allowedKeyActor({ api, policy: POLICIES["api.course.import"] });
  if (!("kind" in actor)) return actor;
  const body = await courseBody(api);
  if (!("kind" in body)) return body;

  try {
    const bytes = body.kind === "json" ? await packCourseJson({ bytes: body.bytes, fetchLink: api.fetchLink }) : body.bytes;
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
    const { courseId, version, updateId, notes } = result;
    return respond({ status: 201, body: { courseId, version, updateId, editUrl: courseEditPath(courseId), notes } });
  } catch (error) {
    return serviceError({ api, error, caller: { keyId: actor.keyId } });
  }
}

const replaceQuerySchema = v.object({
  courseId: idSchema,
  expectedVersion: v.pipe(v.string(), v.regex(/^\d{1,9}$/), v.transform(Number), expectedVersionSchema),
  updateId: v.optional(idSchema),
});

/**
 * POST /api/v1/courses/replace?courseId=<id>&expectedVersion=<n>[&updateId=<id>]: the course sent, as a .zip or as JSON,
 * replaces that draft, which keeps its id. On a course that has left draft it is written to the course's private update
 * (started if none is open; M23, decision 0059); learners see nothing until the author publishes it, which a key can never do. expectedVersion is the update's
 * version when one is open, else the course's, and updateId says which: left out, it means the course itself, so a call
 * without it never writes into an open update (decision 0073). 200 { courseId, version, updateId, notes }. 409
 * VERSION_CONFLICT (without the current version or update).
 */
export async function handleCourseReplace(api: CourseApiOptions): Promise<ApiResponse> {
  const actor = await allowedKeyActor({ api, policy: POLICIES["api.course.replace"] });
  if (!("kind" in actor)) return actor;
  const query = v.safeParse(replaceQuerySchema, {
    courseId: api.url.searchParams.get("courseId") ?? undefined,
    expectedVersion: api.url.searchParams.get("expectedVersion") ?? undefined,
    updateId: api.url.searchParams.get("updateId") ?? undefined,
  });
  if (!query.success) {
    return errorResponse({
      api,
      status: 400,
      code: "VALIDATION_FAILED",
      message: "Send courseId and expectedVersion (from the last answer) in the query, and updateId when that answer had one. Leave updateId out when it was null.",
    });
  }
  const body = await courseBody(api);
  if (!("kind" in body)) return body;
  const target = {
    courseId: query.output.courseId,
    expectedVersion: query.output.expectedVersion,
    expectedUpdateId: query.output.updateId ?? null,
  };

  try {
    // Packing JSON opens picture links, so a stale call stops here first.
    if (body.kind === "json") await checkReplaceTarget({ db: api.db, actorId: actor.userId, ...target });
    const bytes = body.kind === "json" ? await packCourseJson({ bytes: body.bytes, fetchLink: api.fetchLink }) : body.bytes;
    const result = await replaceCourseFromFile({
      db: api.db,
      actorId: actor.userId,
      requestId: api.requestId,
      now: api.now,
      afterCommit: afterCommit(api),
      files: api.files,
      bytes,
      keyId: actor.keyId,
      ...target,
    });
    const { courseId, version, updateId, notes } = result;
    return respond({ status: 200, body: { courseId, version, updateId, notes } });
  } catch (error) {
    return serviceError({ api, error, caller: { keyId: actor.keyId } });
  }
}
