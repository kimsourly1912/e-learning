import { ORPCError } from "@orpc/client";
import * as v from "valibot";
import type { CourseImportOutput } from "#shared/contracts/course";
import { courseFileProblemSchema } from "#shared/documents/course-file";
import type { CourseFileProblem } from "#shared/documents/course-file";
import type { PublishProblem } from "#shared/courses";
import { COURSE_FILE_SIZE_WORDS } from "~/utils/course-file";
import { publishProblemMessage } from "./messages";

// Pure helpers for "Import course" (M19 part B, decision 0056): how to read the server's problem list and how to word
// the notes of a finished import. The server stays the judge of the file.

const importErrorDataSchema = v.object({
  problems: v.array(courseFileProblemSchema),
  moreProblems: v.optional(v.number()),
});

export interface ImportProblems {
  problems: CourseFileProblem[];
  moreProblems: number;
}

/** The problem list of a refused file (400 COURSE_FILE_INVALID), or null for any other error. */
export function importProblemsOf(error: unknown): ImportProblems | null {
  if (!(error instanceof ORPCError) || error.code !== "COURSE_FILE_INVALID") return null;
  const data = v.safeParse(importErrorDataSchema, error.data);
  if (!data.success) return null;
  return { problems: data.output.problems, moreProblems: data.output.moreProblems ?? 0 };
}

/** What an import says to the author; the dialog's own refusals for errors that aren't a problem list. */
const IMPORT_ERROR_MESSAGES: Record<string, string> = {
  CATEGORY_NOT_FOUND: "A category was deleted while the file was importing. Nothing was saved. Try again.",
  PAYLOAD_TOO_LARGE: `That file is too large to send. A course file is up to ${COURSE_FILE_SIZE_WORDS}.`,
  RATE_LIMITED: "Too many imports in a short time. Wait a minute and try again.",
};

export function importErrorMessage(code: string) {
  return IMPORT_ERROR_MESSAGES[code] ?? null;
}

/** What "Replace from course file" (M22) says for the errors an import doesn't have. */
const REPLACE_ERROR_MESSAGES: Record<string, string> = {
  COURSE_NOT_FOUND: "This course no longer exists.",
  COURSE_NOT_DRAFT: "This course was published in another tab or window, so the draft can't be replaced. The page was reloaded: replacing a published course goes into its update.",
  UPDATE_ALREADY_OPEN: "This course already has an update in progress. The page was reloaded: try again.",
  COURSE_HAS_LEARNERS: "Learners have used this course, so its lessons can't be replaced.",
  COURSE_ARCHIVED: "This course is archived. Restore it first. Nothing was replaced.",
  VERSION_CONFLICT: "This course changed in another tab or window. Nothing was replaced.",
};

export function replaceErrorMessage(code: string) {
  return REPLACE_ERROR_MESSAGES[code] ?? importErrorMessage(code);
}

/** Shown in the dialog when the upload never reached the server. Nothing was imported. */
export const IMPORT_OFFLINE_MESSAGE = "Check your connection and try again.";

/**
 * True when the request failed before the server answered. The browser's fetch rejects with a TypeError then, and
 * every answer from the server (even an error) arrives as an ORPCError, so the two can't be mixed up.
 */
export function isConnectionError(error: unknown) {
  return error instanceof TypeError && !(error instanceof ORPCError);
}

export interface ImportNotice {
  /** The category course.json named that matched none of the author's categories. */
  unmatchedCategory: string | null;
  /** What still blocks publishing, as the publish review words it. */
  blockers: string[];
  ignoredFiles: string[];
  /** Unused files past the listed ones. */
  moreIgnoredFiles: number;
}

/** The notes of an import as lines to show, or null when there is nothing to say. */
export function importNotice(notes: CourseImportOutput["notes"]): ImportNotice | null {
  // An unmatched category already says "pick one", so its own publish problem isn't listed a second time.
  const blocking: PublishProblem[] = notes.unmatchedCategory === null ? notes.publishProblems : notes.publishProblems.filter((problem) => problem !== "CATEGORY_MISSING");
  const notice: ImportNotice = {
    unmatchedCategory: notes.unmatchedCategory,
    blockers: blocking.map(publishProblemMessage),
    ignoredFiles: notes.ignoredFiles,
    moreIgnoredFiles: notes.moreIgnoredFiles ?? 0,
  };
  const empty = notice.unmatchedCategory === null && notice.blockers.length === 0 && notice.ignoredFiles.length === 0 && notice.moreIgnoredFiles === 0;
  return empty ? null : notice;
}

/** More unused files than this are folded away behind a "Show" button. */
export const IGNORED_FILES_SHOWN_OPEN = 5;
