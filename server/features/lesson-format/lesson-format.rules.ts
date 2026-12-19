import * as v from "valibot";
import { COURSE_FILE_LIMITS } from "#shared/documents/course-file";
import { LESSON_FORMAT_CHECK_MAX_BYTES } from "#shared/documents/lesson-file";

// How the public check reads its request (M18, decision 0052). Pure and tested without a server.

/** Largest request the check reads (shared, so the published format files state the same limit). */
export const CHECK_MAX_BYTES = LESSON_FORMAT_CHECK_MAX_BYTES;

/** The two ways to send a file: JSON `{ "file": "..." }`, or the file itself as text. */
const FILE_TEXT_TYPES = new Set(["text/markdown", "text/x-markdown", "text/plain"]);

const jsonRequestSchema = v.strictObject({ file: v.string() });

export type CheckRequest =
  | { ok: true; text: string }
  | { ok: false; status: 400 | 413 | 415; code: "VALIDATION_FAILED" | "PAYLOAD_TOO_LARGE" | "UNSUPPORTED_MEDIA_TYPE"; message: string };

/** A declared Content-Length over the limit is refused before a byte is read. */
export function declaredTooLarge(contentLength: string | null | undefined) {
  const declared = contentLength && /^\d+$/.test(contentLength.trim()) ? Number(contentLength.trim()) : null;
  return declared !== null && declared > CHECK_MAX_BYTES;
}

export function tooLarge(): Extract<CheckRequest, { ok: false }> {
  return { ok: false, status: 413, code: "PAYLOAD_TOO_LARGE", message: `Send at most ${CHECK_MAX_BYTES / 1024} KB` };
}

function invalid(message: string): Extract<CheckRequest, { ok: false }> {
  return { ok: false, status: 400, code: "VALIDATION_FAILED", message };
}

/**
 * The lesson file in a check request. JSON must be exactly `{ "file": "<the file>" }`; a text/markdown or text/plain
 * body is the file itself. The bytes must be UTF-8. Anything else is refused with a message saying what to send.
 */
export function readCheckRequest(options: { contentType: string | null | undefined; bytes: Uint8Array }): CheckRequest {
  const { contentType, bytes } = options;
  const type = (contentType ?? "").split(";")[0]!.trim().toLowerCase();
  if (type !== "application/json" && !FILE_TEXT_TYPES.has(type)) {
    return { ok: false, status: 415, code: "UNSUPPORTED_MEDIA_TYPE", message: "Send application/json { \"file\": \"...\" } or the file as text/markdown" };
  }
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return invalid("The request is not UTF-8 text");
  }
  if (FILE_TEXT_TYPES.has(type)) return { ok: true, text };
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return invalid("The request is not valid JSON");
  }
  const parsed = v.safeParse(jsonRequestSchema, json);
  return parsed.success ? { ok: true, text: parsed.output.file } : invalid("Send { \"file\": \"<the lesson file>\" } and nothing else");
}

// The public course check (M19, decision 0056): the request body is the course file itself.

/** Largest course check request: the course file limit. A bigger file gets a 413 without being read. */
export const COURSE_CHECK_MAX_BYTES = COURSE_FILE_LIMITS.packageBytes;

/** Types a .zip is sent as (Windows browsers and curl differ). The bytes are checked anyway. */
const ZIP_TYPES = new Set(["application/zip", "application/x-zip-compressed", "application/octet-stream"]);

export type CourseCheckRequest =
  | { ok: true }
  | { ok: false; status: 413 | 415; code: "PAYLOAD_TOO_LARGE" | "UNSUPPORTED_MEDIA_TYPE"; message: string };

export function courseCheckTooLarge(): Extract<CourseCheckRequest, { ok: false }> {
  return { ok: false, status: 413, code: "PAYLOAD_TOO_LARGE", message: `Send at most ${COURSE_CHECK_MAX_BYTES / 1024 / 1024} MB` };
}

/** A declared Content-Length over the course limit is refused before a byte is read. */
export function courseCheckDeclaredTooLarge(contentLength: string | null | undefined) {
  const declared = contentLength && /^\d+$/.test(contentLength.trim()) ? Number(contentLength.trim()) : null;
  return declared !== null && declared > COURSE_CHECK_MAX_BYTES;
}

/** The course check takes the .zip as the whole body, sent as application/zip. */
export function courseCheckContentType(contentType: string | null | undefined): CourseCheckRequest {
  const type = (contentType ?? "").split(";")[0]!.trim().toLowerCase();
  if (ZIP_TYPES.has(type)) return { ok: true };
  return { ok: false, status: 415, code: "UNSUPPORTED_MEDIA_TYPE", message: "Send the course file (.zip) as the body, with content-type application/zip" };
}
