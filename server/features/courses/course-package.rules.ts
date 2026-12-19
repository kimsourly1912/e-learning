import { unzipSync } from "fflate";
import { COURSE_FILE_LIMITS, COURSE_LIMIT_WORDS, COURSE_MANIFEST_NAME, COURSE_PACKAGE_FOLDERS, sizeWords } from "#shared/documents/course-file";
import type { CourseFileProblem } from "#shared/documents/course-file";

// Pure rules for a course file's .zip (M19, decision 0056): unpacking it within the limits, which paths are allowed,
// the one wrapper folder, resolving the relative paths a lesson file uses, and matching the category by name. Tested
// without a database or a server.
//
// The zip is read with fflate 0.8.4 `unzipSync` (central directory, so a damaged zip fails instead of being half read).
// Its `filter` sees each entry's sizes before the entry is inflated: the unpacked sizes and the file count are added up
// there and the unzip stops past a limit, before inflating anything more. fflate inflates a compressed entry into a
// buffer of exactly its declared size and refuses a declared size over 1,032 times the compressed size (the most
// DEFLATE can reach), so it can't grow past what was counted. A stored (uncompressed) entry is copied at its compressed
// size whatever it declares, so that size is counted. Memory stays under the unpacked limit.

/** One unpacked file, by its path from the folder holding course.json. */
export type PackageFiles = Map<string, Uint8Array>;

export interface UnpackedPackage {
  files: PackageFiles;
  /** Entries skipped on purpose: folders, and what macOS adds to a zip (`__MACOSX/`, `.DS_Store`). */
  skipped: number;
}

export type UnpackResult = { ok: true; package: UnpackedPackage } | { ok: false; problems: CourseFileProblem[] };

/** A zip starts with a local file header ("PK\x03\x04"), or is an empty zip ("PK\x05\x06"). */
export function looksLikeZip(bytes: Uint8Array) {
  return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4B
    && ((bytes[2] === 0x03 && bytes[3] === 0x04) || (bytes[2] === 0x05 && bytes[3] === 0x06));
}

/** Entries no author put there on purpose: macOS's resource folder and Finder files. */
function isSystemEntry(name: string) {
  return name.startsWith("__MACOSX/") || name.split("/").some((part) => part === ".DS_Store");
}

/** Thrown from the unzip filter to stop at a limit; carries the problem (a tagged Error, no class: project rule). */
type PackageLimitError = Error & { readonly limitProblem: CourseFileProblem };

function packageLimitError(problem: CourseFileProblem): PackageLimitError {
  return Object.assign(new Error(problem.message), { limitProblem: problem });
}

function isPackageLimitError(value: unknown): value is PackageLimitError {
  return value instanceof Error && "limitProblem" in value;
}

/**
 * Why a zip entry's name isn't allowed, or null when it is. Refused: a name over the path length limit, an absolute
 * path, a backslash, an empty, `.` or `..` part (no path may leave the folder), and control characters.
 */
export function entryNameProblem(name: string) {
  if (name.length > COURSE_FILE_LIMITS.pathLength) return `has a name over ${COURSE_FILE_LIMITS.pathLength} characters`;
  if (name.includes("\\")) return "uses a backslash; zip the folder again with forward slashes";
  if (name.startsWith("/") || /^[a-z]:/i.test(name)) return "is an absolute path";
  // A control character in a path would make the messages and the R2 keys hard to read.
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001F\u007F]/.test(name)) return "has a control character in its name";
  const parts = name.replace(/\/$/, "").split("/");
  if (parts.some((part) => part === "" || part === "." || part === "..")) return "has an empty, . or .. part";
  return null;
}

const invalid = (message: string, file?: string): CourseFileProblem => ({ code: "PACKAGE_INVALID", ...(file ? { file } : {}), message });

/** An entry name shown back in a problem, shortened (a refused name may be very long). */
function shownName(name: string) {
  return name.length > 80 ? `${name.slice(0, 77)}...` : name;
}

/**
 * Unpacks a course file. Refuses a zip that isn't one or is damaged, a path that isn't allowed, a name that appears
 * twice, and a package past the unpacked size or file count limits (counted from each entry's header before it is
 * inflated). The size of the zip itself is checked by the caller first.
 */
export function unpackCoursePackage(bytes: Uint8Array): UnpackResult {
  if (!looksLikeZip(bytes)) return { ok: false, problems: [invalid("This file isn't a zip, or it is damaged. Zip the course folder again.")] };

  const problems: CourseFileProblem[] = [];
  let files = 0;
  let unpackedBytes = 0;
  let skipped = 0;
  // fflate keeps the last of two entries with one name: refuse instead, so the file checked is the file meant.
  const names = new Set<string>();
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(bytes, {
      filter: (entry) => {
        if (entry.name.endsWith("/") || isSystemEntry(entry.name)) {
          skipped += 1;
          return false;
        }
        const problem = entryNameProblem(entry.name);
        if (problem) {
          problems.push(invalid(`${shownName(entry.name)} ${problem}.`, shownName(entry.name)));
          return false;
        }
        if (names.has(entry.name)) {
          problems.push(invalid(`${entry.name} is in the zip twice. Zip the course folder again.`, entry.name));
          return false;
        }
        names.add(entry.name);
        files += 1;
        // A stored entry (compression 0) is copied at its compressed size, whatever size it declares.
        unpackedBytes += entry.compression === 0 ? Math.max(entry.size, entry.originalSize) : entry.originalSize;
        if (files > COURSE_FILE_LIMITS.files) {
          throw packageLimitError({ code: "LIMIT_EXCEEDED", message: `The course file holds more than ${COURSE_FILE_LIMITS.files} files. One import takes at most ${COURSE_FILE_LIMITS.files}.` });
        }
        if (unpackedBytes > COURSE_FILE_LIMITS.unpackedBytes) {
          throw packageLimitError({ code: "LIMIT_EXCEEDED", message: `The course file unpacks to more than ${COURSE_LIMIT_WORDS.unpacked}. One import takes at most ${COURSE_LIMIT_WORDS.unpacked}.` });
        }
        return true;
      },
    });
  } catch (error) {
    if (isPackageLimitError(error)) return { ok: false, problems: [error.limitProblem] };
    return { ok: false, problems: [invalid("This file isn't a zip, or it is damaged. Zip the course folder again.")] };
  }
  if (problems.length > 0) return { ok: false, problems };

  const placed = placeEntries(Object.entries(entries));
  if (!placed.ok) return placed;
  return { ok: true, package: { files: placed.files, skipped } };
}

/**
 * Takes off one wrapper folder (a zip made by right-clicking a folder holds `intro-sql/course.json`), then checks the
 * layout: files at the top, under lessons/ or under images/. A file in any other folder is refused.
 */
export function placeEntries(entries: readonly (readonly [string, Uint8Array])[]): { ok: true; files: PackageFiles } | { ok: false; problems: CourseFileProblem[] } {
  const tops = new Set(entries.map(([name]) => name.split("/")[0]));
  const [onlyTop] = tops;
  const wrapped = tops.size === 1 && onlyTop !== undefined && entries.every(([name]) => name.includes("/"))
    && !(COURSE_PACKAGE_FOLDERS as readonly string[]).includes(onlyTop);
  const files: PackageFiles = new Map();
  const problems: CourseFileProblem[] = [];
  for (const [name, data] of entries) {
    const path = wrapped ? name.slice(name.indexOf("/") + 1) : name;
    const folder = path.includes("/") ? path.slice(0, path.indexOf("/")) : null;
    if (folder !== null && !(COURSE_PACKAGE_FOLDERS as readonly string[]).includes(folder)) {
      problems.push(invalid(`${path} is in a folder a course file can't have. Put lesson files under lessons/ and images under images/.`, path));
      continue;
    }
    files.set(path, data);
  }
  return problems.length > 0 ? { ok: false, problems } : { ok: true, files };
}

/**
 * A path written in the package, from the file that writes it: course.json's paths start at the top folder, a lesson
 * file's relative image paths start at that file's folder (`../images/a.png` from lessons/). Null for a path that
 * leaves the package, is absolute, or has a scheme. Percent-escapes are read (`my%20image.png`).
 */
export function resolvePackagePath(options: { from: string; path: string }) {
  const { from, path } = options;
  let text = path.trim();
  if (text === "" || /^[a-z][a-z0-9+.-]*:/i.test(text) || text.startsWith("/") || text.includes("\\")) return null;
  text = text.split(/[?#]/)[0]!;
  try {
    text = decodeURIComponent(text);
  } catch {
    return null;
  }
  const folder = from.includes("/") ? from.slice(0, from.lastIndexOf("/")).split("/") : [];
  const parts = [...folder];
  for (const part of text.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      if (parts.length === 0) return null;
      parts.pop();
    } else parts.push(part);
  }
  return parts.length > 0 ? parts.join("/") : null;
}

/** The manifest's own file. */
export function findManifest(files: PackageFiles) {
  return files.get(COURSE_MANIFEST_NAME) ?? null;
}

/** Text of a package file, or null when it isn't UTF-8. */
export function decodeText(bytes: Uint8Array) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

export interface CategoryRef {
  id: string;
  name: string;
}

/** The category whose name matches, case and spaces at the ends ignored; null when none does (no category is made). */
export function matchCategory(options: { name: string | undefined; categories: readonly CategoryRef[] }) {
  const { name, categories } = options;
  if (name === undefined) return null;
  const wanted = name.trim().toLowerCase();
  return categories.find((category) => category.name.trim().toLowerCase() === wanted) ?? null;
}

/**
 * The files the import didn't use: anything but course.json that no lesson, image or cover path named. Listed so a
 * typo in a path is easy to spot.
 */
export function ignoredFiles(options: { files: PackageFiles; used: ReadonlySet<string> }) {
  const { files, used } = options;
  return [...files.keys()].filter((path) => path !== COURSE_MANIFEST_NAME && !used.has(path)).sort();
}

/** "14 MB" in a message about the zip's own size. */
export function packageTooLargeMessage(bytes: number) {
  return `The course file is ${sizeWords(bytes)}. The limit is ${COURSE_LIMIT_WORDS.package}. Import the lessons first and add the large images in the editor.`;
}
