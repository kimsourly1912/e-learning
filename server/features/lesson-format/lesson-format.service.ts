import { checkCoursePackage, checkFormatDocument } from "#server/features/courses";
import type { CoursePackageCheck } from "#server/features/courses";
import { LESSON_FORMAT, LESSON_FORMAT_CHECK_MAX_PROBLEMS, parseLessonFile } from "#shared/documents/lesson-file";
import type { LessonFileProblem, LessonFrontMatter } from "#shared/documents/lesson-file";

// The public lesson format check (M18, decision 0052): reads a lesson file and lists every problem a save would
// refuse it for. Stores nothing, reads no database and no session; the answer depends only on the file.

export interface LessonFileCheck {
  /** True when the file has no problems: the editor can import it and Save will pass the same checks. */
  ok: boolean;
  format: typeof LESSON_FORMAT;
  /** The front matter as read, when it has no problems. */
  lesson: LessonFrontMatter | null;
  /** Front matter problems first (with their line), then the body's (allowlist codes, no line yet). At most 50. */
  problems: LessonFileProblem[];
  /** How many more problems the file has past the first 50; left out when none. */
  moreProblems?: number;
}

/**
 * Checks a lesson file: its front matter here, its body with the courses feature's allowlist (images by shape only,
 * as there is no lesson). Both are always checked, so one answer lists everything to fix (the first 50, with a count of the rest). Throws 400
 * DOCUMENT_TOO_LARGE for a body past the document limits.
 */
export async function checkLessonFile(options: { text: string }): Promise<LessonFileCheck> {
  const { text } = options;
  const parsed = await parseLessonFile({ text });
  const bodyProblems = await checkFormatDocument({ markdown: parsed.body });
  const problems = [...parsed.problems, ...bodyProblems];
  const result: LessonFileCheck = {
    ok: problems.length === 0,
    format: LESSON_FORMAT,
    lesson: parsed.frontMatter,
    problems: problems.slice(0, LESSON_FORMAT_CHECK_MAX_PROBLEMS),
  };
  const more = problems.length - LESSON_FORMAT_CHECK_MAX_PROBLEMS;
  return more > 0 ? { ...result, moreProblems: more } : result;
}

/**
 * The public course check (M19, decision 0056): every problem an import would refuse a course file for, from the
 * courses feature (the same preparation an import runs). Stores nothing, reads no database and no session.
 */
export async function checkCourseFile(options: { bytes: Uint8Array }): Promise<CoursePackageCheck> {
  return checkCoursePackage(options);
}
