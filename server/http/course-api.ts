import * as v from "valibot";
import { apiKeyActor } from "#server/auth/api-key-actor";
import type { ApiKeyActor } from "#server/auth/actor";
import type { Auth } from "#server/auth/auth";
import { POLICIES } from "#server/auth/policies";
import type { PolicyCheck } from "#server/auth/policies";
import { importCourse, replaceCourseFromFile } from "#server/features/courses";
import { courseCheckContentType } from "#server/features/lesson-format";
import type { OutboxSenders } from "#server/features/outbox";
import type { Db } from "#server/utils/db";
import type { FileStore } from "#server/utils/file-store";
import { expectedVersionSchema, idSchema } from "#shared/courses";
import { afterCommit, courseBody, courseEditPath, errorResponse, respond, serviceError } from "./api-response";
import type { ApiRequest, ApiResponse } from "./api-response";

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

/** One message for a missing, wrong, cut, expired or revoked key, so a caller learns nothing about which. */
export const API_KEY_INVALID_MESSAGE = "The API key is missing, wrong, expired or revoked. Ask the author for a new key.";

export interface CourseApiOptions extends ApiRequest {
  auth: Auth;
  db: Db;
  files: FileStore;
  outboxSenders: OutboxSenders;
  now: number;
  /** Keeps the Worker alive for work after the response (the R2 deletes a replace queued). */
  waitUntil: (promise: Promise<unknown>) => void;
}

/** The key actor allowed by this route's policy, or the refusal (401, 403 or 429). */
async function allowedKeyActor(options: { api: CourseApiOptions; policy: PolicyCheck }): Promise<ApiKeyActor | ApiResponse> {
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

/** The course file from the body: application/zip, at most 10 MB. */
async function zipBody(api: CourseApiOptions): Promise<Uint8Array | ApiResponse> {
  const type = courseCheckContentType(api.headers.get("content-type"));
  if (!type.ok) return errorResponse({ api, status: type.status, code: type.code, message: type.message });
  return courseBody(api);
}

/** POST /api/v1/courses/import: the file becomes a brand-new draft. 201 { courseId, version, editUrl, notes }. */
export async function handleCourseImport(api: CourseApiOptions): Promise<ApiResponse> {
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
    return serviceError({ api, error, caller: { keyId: actor.keyId } });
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
export async function handleCourseReplace(api: CourseApiOptions): Promise<ApiResponse> {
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
    return serviceError({ api, error, caller: { keyId: actor.keyId } });
  }
}
