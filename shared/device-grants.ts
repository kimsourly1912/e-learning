import * as v from "valibot";
import { COURSE_FILE_LIMITS } from "#shared/documents/course-file";

// Approve first, then upload (M26, decision 0066): the names and numbers the server, the Allow page and /ai.md share.
// The flow is the OAuth device flow (RFC 8628) in a small form: an AI asks for a code, an author allows it, and the AI
// gets a token that saves one draft.

/** The API's three paths (exact, no variants). Origin-exempt and limited per IP. */
export const DEVICE_CODE_API_PATH = "/api/v1/device/code";
export const DEVICE_TOKEN_API_PATH = "/api/v1/device/token";
export const COURSE_UPLOAD_API_PATH = "/api/v1/courses/upload";

/** The Allow page (M26 part B). */
export const APPROVE_PAGE_PATH = "/approve";

/** How long a code can be allowed and collected. */
export const DEVICE_CODE_SECONDS = 600;
/** The shortest time between two polls; faster is `slow_down`. */
export const DEVICE_POLL_SECONDS = 5;
/** How long an upload token lasts. It also ends with its first successful save. */
export const UPLOAD_TOKEN_SECONDS = 900;
/** Codes one IP may have waiting at once. */
export const DEVICE_OPEN_CODES_PER_IP = 3;

/** Every upload token starts with this, so a leaked one is easy to recognise. Never "el_", an API key's prefix. */
export const UPLOAD_TOKEN_PREFIX = "elu_";

/** RFC 8628's set (6.1): consonants only, so no letters that look alike and no words. 20^8 codes. */
export const USER_CODE_ALPHABET = "BCDFGHJKLMNPQRSTVWXZ";
export const USER_CODE_LENGTH = 8;

const USER_CODE_PATTERN = new RegExp(`^[${USER_CODE_ALPHABET}]{${USER_CODE_LENGTH}}$`);

/** The code as people read it: KQTM-RTXP. */
export function formatUserCode(code: string) {
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

/** A typed code as it is stored: capitals, without spaces and dashes. */
export const userCodeSchema = v.pipe(
  v.string(),
  v.maxLength(32, "Enter the 8 letters your AI showed you"),
  v.transform((value) => value.replace(/[\s-]/g, "").toUpperCase()),
  v.regex(USER_CODE_PATTERN, "Enter the 8 letters your AI showed you"),
);

/** Largest upload, as JSON or as a zip: the course file limit. */
export const COURSE_UPLOAD_MAX_BYTES = COURSE_FILE_LIMITS.packageBytes;

/**
 * A course sent as JSON instead of a zip. The server packs it into the same course file (course/v1): `course` is
 * course.json, `lessons` holds each lesson file's text by its path, and `images` a public https link for each image path.
 */
export const courseJsonSchema = v.strictObject({
  course: v.looseObject({}),
  lessons: v.optional(v.record(v.string(), v.string()), {}),
  images: v.optional(v.record(v.string(), v.string()), {}),
});
export type CourseJson = v.InferOutput<typeof courseJsonSchema>;
