import { COURSE_FILE_LIMITS, courseProblemFix } from "#shared/documents/course-file";
import type { CourseFileProblem } from "#shared/documents/course-file";

// Helpers for a course file (.zip, course/v1) shared by the author's "Import course" dialog and the public
// /course-format page's "Check a file" box. The server stays the judge: these only save sending a file it would refuse
// at once, and word its problem list.

const MB = 1024 * 1024;

/** The size limit in words, from the same constant the server checks with. */
export const COURSE_FILE_SIZE_WORDS = `${COURSE_FILE_LIMITS.packageBytes / MB} MB`;

/** Why a picked file can't be sent (wrong type, empty, too large), or null when it may be. */
export function courseFileProblem(file: File) {
  if (!file.name.toLowerCase().endsWith(".zip")) return `${file.name} is not a .zip file. Zip the course folder and choose that file.`;
  if (file.size === 0) return `${file.name} is empty.`;
  if (file.size > COURSE_FILE_LIMITS.packageBytes) return `${file.name} is larger than ${COURSE_FILE_SIZE_WORDS}. Import the lessons first and add large images in the editor.`;
  return null;
}

export interface ProblemGroup {
  /** The file the problems are in, or "The course file" for the zip itself. */
  file: string;
  problems: { message: string; fix: string }[];
}

/** Problems grouped by file, in the order the server found them. A problem's message already names its place (section and lesson by number and title). */
export function groupProblems(problems: readonly CourseFileProblem[]): ProblemGroup[] {
  const groups = new Map<string, ProblemGroup>();
  for (const problem of problems) {
    const file = problem.file ?? "The course file";
    const group = groups.get(file) ?? { file, problems: [] };
    group.problems.push({ message: problem.message, fix: courseProblemFix(problem) });
    groups.set(file, group);
  }
  return [...groups.values()];
}
