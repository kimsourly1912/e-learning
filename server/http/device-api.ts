import * as v from "valibot";
import { POLICIES } from "#server/auth/policies";
import { packCourseJson } from "#server/features/courses";
import type { FetchLink } from "#server/features/courses";
import { createDeviceGrant, deviceActor, pollDeviceGrant, uploadCourse, uploadTokenInvalidError } from "#server/features/device-grants";
import type { DevicePollResult } from "#server/features/device-grants";
import { courseCheckContentType } from "#server/features/lesson-format";
import type { OutboxSenders } from "#server/features/outbox";
import { clientIpKey } from "#server/utils/client-ip";
import type { Db } from "#server/utils/db";
import { isAppError } from "#server/utils/errors";
import type { FileStore } from "#server/utils/file-store";
import { readLimitedBody } from "#server/utils/request-body";
import { APPROVE_PAGE_PATH, DEVICE_CODE_SECONDS, DEVICE_POLL_SECONDS, UPLOAD_TOKEN_SECONDS } from "#shared/device-grants";
import { afterCommit, courseBody, courseEditPath, errorResponse, respond, serviceError } from "./api-response";
import type { ApiRequest, ApiResponse } from "./api-response";

// Approve first, then upload (M26, decision 0066): the three routes an AI calls. Before these run, middleware has set the
// request id, let these exact paths through the origin check (no cookie is ever read here) and applied the limit of
// each, refusing all calls when a limiter is missing. The author's part, the Allow page, is deviceGrant.* on /rpc.
// Errors use the app's format, except polling, which answers as RFC 8628 says. No CORS headers; nothing is cached. No
// log or audit row ever holds a code or a token.

interface DeviceApiOptions extends ApiRequest {
  db: Db;
  now: number;
}

export interface DeviceCodeOptions extends DeviceApiOptions {
  /** The server's secret, the key of the HMAC that stands in for the caller's IP. */
  secret: string;
  /** The site's address without a trailing slash. */
  siteOrigin: string;
}

/** POST /api/v1/device/code: a code for a person to allow. 200 { deviceCode, userCode, verifyUrl, expiresIn, interval }. */
export async function handleDeviceCode(options: DeviceCodeOptions): Promise<ApiResponse> {
  const { db, now, secret, siteOrigin, ...api } = options;
  if (POLICIES["api.device.code"]() !== "allow") return errorResponse({ api, status: 403, code: "FORBIDDEN", message: "Not allowed" });
  const ip = clientIpKey(api.headers.get("cf-connecting-ip"));
  try {
    const { deviceCode, userCode } = await createDeviceGrant({ db, ip, secret, now });
    return respond({
      status: 200,
      body: { deviceCode, userCode, verifyUrl: `${siteOrigin}${APPROVE_PAGE_PATH}?code=${userCode}`, expiresIn: DEVICE_CODE_SECONDS, interval: DEVICE_POLL_SECONDS },
    });
  } catch (error) {
    const response = serviceError({ api, error });
    if (!isAppError(error) || error.code !== "TOO_MANY_OPEN_CODES") return response;
    return { ...response, headers: { ...response.headers, "retry-after": String(error.data?.retryAfterSeconds) } };
  }
}

const POLL_MAX_BYTES = 4 * 1024;
const pollSchema = v.object({ deviceCode: v.pipe(v.string(), v.minLength(1), v.maxLength(200)) });

const POLL_ERRORS: Record<Exclude<DevicePollResult["status"], "approved">, string> = {
  authorization_pending: `Nobody has allowed the code yet. Ask again in ${DEVICE_POLL_SECONDS} seconds.`,
  slow_down: `Wait at least ${DEVICE_POLL_SECONDS} seconds between calls. Add ${DEVICE_POLL_SECONDS} seconds to your wait.`,
  access_denied: "The person refused the code. Stop.",
  expired_token: "The code is unknown, expired or already collected. Ask for a new one.",
};

function pollError(options: { error: string; description: string }) {
  const { error, description } = options;
  return respond({ status: 400, body: { error, error_description: description } });
}

async function readDeviceCode(api: ApiRequest) {
  const bytes = await readLimitedBody({ body: api.body, maxBytes: POLL_MAX_BYTES });
  if (bytes === "too_large") return null;
  try {
    const parsed = v.safeParse(pollSchema, JSON.parse(new TextDecoder().decode(bytes)));
    return parsed.success ? parsed.output.deviceCode : null;
  } catch {
    return null;
  }
}

/** POST /api/v1/device/token { deviceCode }: 200 { uploadToken, expiresIn } once, else RFC 8628's 400 { error }. */
export async function handleDeviceToken(options: DeviceApiOptions): Promise<ApiResponse> {
  const { db, now, ...api } = options;
  if (POLICIES["api.device.token"]() !== "allow") return errorResponse({ api, status: 403, code: "FORBIDDEN", message: "Not allowed" });
  const deviceCode = await readDeviceCode(api);
  if (deviceCode === null) return pollError({ error: "invalid_request", description: "Send JSON { \"deviceCode\": \"...\" }" });
  try {
    const result = await pollDeviceGrant({ db, deviceCode, now });
    if (result.status !== "approved") return pollError({ error: result.status, description: POLL_ERRORS[result.status] });
    return respond({ status: 200, body: { uploadToken: result.uploadToken, expiresIn: UPLOAD_TOKEN_SECONDS } });
  } catch (error) {
    return serviceError({ api, error });
  }
}

export interface CourseUploadOptions extends DeviceApiOptions {
  files: FileStore;
  outboxSenders: OutboxSenders;
  /** Keeps the Worker alive for work after the response (the R2 deletes a replace queued). */
  waitUntil: (promise: Promise<unknown>) => void;
  /** Opens image links; the Worker's `fetch` when left out. */
  fetchLink?: FetchLink;
}

function uploadKind(contentType: string | null) {
  if ((contentType ?? "").split(";")[0]!.trim().toLowerCase() === "application/json") return "json";
  return courseCheckContentType(contentType).ok ? "zip" : null;
}

/**
 * POST /api/v1/courses/upload with `Authorization: Bearer elu_...`: saves the one draft its author allowed. The token is
 * read before the body. 201 { courseId, version, editUrl, notes }.
 */
export async function handleCourseUpload(options: CourseUploadOptions): Promise<ApiResponse> {
  const { db, now, files, outboxSenders, waitUntil, fetchLink, ...api } = options;
  let grantId: string | undefined;
  try {
    const actor = await deviceActor({ db, authorization: api.headers.get("authorization"), now });
    if (!actor) throw uploadTokenInvalidError();
    grantId = actor.grantId;
    if (POLICIES["api.course.upload"](actor) !== "allow") {
      return errorResponse({ api, status: 403, code: "FORBIDDEN", message: "The person who allowed this upload is no longer an author." });
    }

    const kind = uploadKind(api.headers.get("content-type"));
    if (!kind) {
      const message = "Send the course as application/json, or the course file (.zip) as application/zip";
      return errorResponse({ api, status: 415, code: "UNSUPPORTED_MEDIA_TYPE", message });
    }
    const body = await courseBody(api);
    if (!(body instanceof Uint8Array)) return body;

    const bytes = kind === "json" ? await packCourseJson({ bytes: body, fetchLink }) : body;
    const { requestId } = api;
    const { courseId, version, notes } = await uploadCourse({
      db,
      actor,
      files,
      bytes,
      requestId,
      now,
      afterCommit: afterCommit({ db, outboxSenders, requestId, waitUntil }),
    });
    return respond({ status: 201, body: { courseId, version, editUrl: courseEditPath(courseId), notes } });
  } catch (error) {
    return serviceError({ api, error, caller: grantId === undefined ? undefined : { grantId } });
  }
}
