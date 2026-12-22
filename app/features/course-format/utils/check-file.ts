import * as v from "valibot";
import { COURSE_FORMAT_CHECK_PATH, courseFileProblemSchema } from "#shared/documents/course-file";
import { COURSE_FILE_SIZE_WORDS, courseFileProblem } from "~/utils/course-file";

// The "Check a file" box calls the public course check (decision 0056): plain HTTP, the .zip as the body, no account,
// nothing stored. The answer is read with Valibot, so a changed answer shows up as an error here and not as a blank list.

const answerSchema = v.object({
  ok: v.boolean(),
  format: v.string(),
  course: v.nullable(
    v.object({ title: v.string(), sections: v.number(), lessons: v.number(), questions: v.number(), images: v.number() }),
  ),
  problems: v.array(courseFileProblemSchema),
  moreProblems: v.optional(v.number()),
  ignoredFiles: v.array(v.string()),
  moreIgnoredFiles: v.optional(v.number()),
});
export type CourseCheckAnswer = v.InferOutput<typeof answerSchema>;

export type CourseCheckResult = { ok: true; answer: CourseCheckAnswer } | { ok: false; message: string };

const STATUS_MESSAGES: Record<number, string> = {
  413: `This file is too large to check (${COURSE_FILE_SIZE_WORDS} at most).`,
  415: "Only a .zip file can be checked.",
  429: "Too many checks from this connection. Wait a minute and try again.",
  503: "The check is unavailable for a moment. Try again shortly.",
};

/** What a failed check call means for the visitor. */
export function courseCheckFailureMessage(status: number | undefined) {
  return (status !== undefined && STATUS_MESSAGES[status]) || "The check didn't work. Check your connection and try again.";
}

/** Posts the .zip to the check. Never throws: a refusal or a network error comes back as a message. Runs in the browser. */
export async function checkCourseFile(options: { file: File }): Promise<CourseCheckResult> {
  const { file } = options;
  const problem = courseFileProblem(file);
  if (problem) return { ok: false, message: problem };
  try {
    const response = await fetch(COURSE_FORMAT_CHECK_PATH, { method: "POST", headers: { "content-type": "application/zip" }, body: file });
    if (!response.ok) return { ok: false, message: courseCheckFailureMessage(response.status) };
    const answer = v.safeParse(answerSchema, await response.json());
    return answer.success ? { ok: true, answer: answer.output } : { ok: false, message: courseCheckFailureMessage(undefined) };
  } catch {
    return { ok: false, message: courseCheckFailureMessage(undefined) };
  }
}
