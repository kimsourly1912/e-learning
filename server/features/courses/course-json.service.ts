import { zipSync } from "fflate";
import type { Zippable } from "fflate";
import * as v from "valibot";
import { isAppError, sharedError } from "#server/utils/errors";
import { courseJsonSchema } from "#shared/device-grants";
import type { CourseJson } from "#shared/device-grants";
import { COURSE_FILE_LIMITS, COURSE_LIMIT_WORDS, COURSE_MANIFEST_NAME, limitProblems } from "#shared/documents/course-file";
import type { CourseFileProblem } from "#shared/documents/course-file";
import { checkCoursePackageFiles } from "./course-import.service";
import { decodeText, packageTooLargeMessage } from "./course-package.rules";
import { courseFileInvalidError } from "./courses.errors";
import { readImageLink } from "./image-link.service";
import type { FetchLink } from "./image-link.service";

// A course sent as JSON (M26, decision 0066), packed into the course file an author would zip, so there is one check and
// one import whatever the AI sent. Nothing here decides if the course is good: paths, limits, lessons and questions are
// the course file's own rules.

/**
 * A whole 1 x 1 PNG (signature, IHDR, IDAT, IEND; a cut one is refused, decision 0077): it passes the picture check until
 * the picture's link is opened.
 */
const PICTURE_TO_COME = new Uint8Array([
  0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A,
  0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 0x1F, 0x15, 0xC4, 0x89,
  0, 0, 0, 0x0B, 0x49, 0x44, 0x41, 0x54, 0x78, 0xDA, 0x63, 0x60, 0, 2, 0, 0, 5, 0, 1, 0xE9, 0xFA, 0xDC, 0xD8,
  0, 0, 0, 0, 0x49, 0x45, 0x4E, 0x44, 0xAE, 0x42, 0x60, 0x82,
]);
const PARALLEL_LINKS = 6;

function readCourseJson(bytes: Uint8Array): CourseJson {
  const text = decodeText(bytes);
  let json: unknown;
  try {
    json = text === null ? undefined : JSON.parse(text);
  } catch {
    json = undefined;
  }
  if (json === undefined) throw sharedError({ code: "VALIDATION_FAILED", message: "The request isn't valid JSON in UTF-8" });
  const parsed = v.safeParse(courseJsonSchema, json);
  if (parsed.success) return parsed.output;
  const at = v.getDotPath(parsed.issues[0]);
  throw sharedError({
    code: "VALIDATION_FAILED",
    message: `Send { course, lessons: { path: markdown }, images: { path: link } } and nothing else${at ? ` (see ${at.slice(0, 80)})` : ""}`,
  });
}

/**
 * Lessons and images stay under their own folder, so neither can stand in for course.json or for each other. A name too
 * long for the course file is refused here, because a zip can't hold every length.
 */
function pathProblems(json: CourseJson): CourseFileProblem[] {
  const wrong = [
    ...Object.keys(json.lessons).filter((path) => !path.startsWith("lessons/")).map((path) => ({ path, folder: "lessons/" })),
    ...Object.keys(json.images).filter((path) => !path.startsWith("images/")).map((path) => ({ path, folder: "images/" })),
  ];
  const tooLong = [...Object.keys(json.lessons), ...Object.keys(json.images)].filter((path) => path.length > COURSE_FILE_LIMITS.pathLength);
  return [
    ...wrong.map(({ path, folder }) => ({ code: "PACKAGE_INVALID" as const, message: `${path.slice(0, 80)} must be a path under ${folder}` })),
    ...tooLong.map((path) => ({ code: "PACKAGE_INVALID" as const, message: `${path.slice(0, 80)}... has a name over ${COURSE_FILE_LIMITS.pathLength} characters` })),
  ];
}

/** course.json's text. JSON.parse reads deeper nesting than JSON.stringify can write. */
function manifestText(course: CourseJson["course"]) {
  try {
    return JSON.stringify(course);
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    throw sharedError({ code: "VALIDATION_FAILED", message: "course is nested too deeply" });
  }
}

/** Stored, not compressed: pictures don't shrink, and it saves the Worker's time. */
function pack(options: { json: CourseJson; pictures: ReadonlyMap<string, Uint8Array> }) {
  const { json, pictures } = options;
  const encoder = new TextEncoder();
  const files: Zippable = { [COURSE_MANIFEST_NAME]: encoder.encode(manifestText(json.course)) };
  for (const [path, markdown] of Object.entries(json.lessons)) files[path] = encoder.encode(markdown);
  for (const path of Object.keys(json.images)) files[path] = pictures.get(path) ?? PICTURE_TO_COME;
  return zipSync(files, { level: 0 });
}

/** Opens the picture links a few at a time, under the rules of decision 0061, and stops at the course file's size. */
async function readPictures(options: { links: [path: string, url: string][]; fetchLink?: FetchLink }) {
  const { links, fetchLink } = options;
  const pictures = new Map<string, Uint8Array>();
  const problems: CourseFileProblem[] = [];
  const queue = [...links];
  let total = 0;
  async function worker() {
    for (let link = queue.shift(); link; link = queue.shift()) {
      const [path, url] = link;
      try {
        const { bytes } = await readImageLink({ url, fetchLink });
        total += bytes.byteLength;
        if (total > COURSE_FILE_LIMITS.packageBytes) queue.length = 0;
        pictures.set(path, bytes);
      } catch (error) {
        if (!isAppError(error)) throw error;
        problems.push({ code: "IMAGE_INVALID", file: path, message: `${path}: ${error.message}. Use a public https link to a PNG, JPEG or WebP image up to ${COURSE_LIMIT_WORDS.image}, at most ${COURSE_LIMIT_WORDS.imagePixels}.` });
      }
    }
  }
  await Promise.all(Array.from({ length: PARALLEL_LINKS }, () => worker()));
  if (total > COURSE_FILE_LIMITS.packageBytes) problems.push({ code: "PACKAGE_TOO_LARGE", message: packageTooLargeMessage(total) });
  return { pictures, problems };
}

export interface PackCourseJsonOptions {
  /** The request body. */
  bytes: Uint8Array;
  /** The Worker's `fetch`; tests give their own. */
  fetchLink?: FetchLink;
}

/**
 * The course file (.zip) of a course sent as JSON. The whole course is checked before any link is opened, so a course
 * with a mistake costs no requests to other sites; only pictures the course shows are read. 400 VALIDATION_FAILED for
 * a body of another shape, 400 COURSE_FILE_INVALID with the problems for the rest.
 */
export async function packCourseJson(options: PackCourseJsonOptions) {
  const { bytes, fetchLink } = options;
  const json = readCourseJson(bytes);
  const badPaths = pathProblems(json);
  if (badPaths.length > 0) throw courseFileInvalidError(limitProblems(badPaths));

  const draft = pack({ json, pictures: new Map() });
  // Without pictures the import's own check is enough.
  if (Object.keys(json.images).length === 0) return draft;
  const { check, unusedFiles } = await checkCoursePackageFiles({ bytes: draft });
  if (!check.ok) throw courseFileInvalidError({ problems: check.problems, ...(check.moreProblems ? { moreProblems: check.moreProblems } : {}) });

  const unused = new Set(unusedFiles);
  const { pictures, problems } = await readPictures({ links: Object.entries(json.images).filter(([path]) => !unused.has(path)), fetchLink });
  if (problems.length > 0) throw courseFileInvalidError(limitProblems(problems));
  return pack({ json, pictures });
}
