import * as v from "valibot";
import { LESSON_FORMAT_CHECK_MAX_BYTES, LESSON_FORMAT_CHECK_PATH, lessonFileProblemSchema } from "#shared/documents/lesson-file";

// The "Check a file" box calls the public check (decision 0052): plain HTTP, no account, nothing stored. The answer is
// read with Valibot, so a changed answer shows up as an error here and not as a blank list.

const answerSchema = v.object({
  ok: v.boolean(),
  problems: v.array(lessonFileProblemSchema),
  moreProblems: v.optional(v.number()),
});
export type FormatCheckAnswer = v.InferOutput<typeof answerSchema>;

export type FormatCheckResult = { ok: true; answer: FormatCheckAnswer } | { ok: false; message: string };

/** The file's size as the check counts it: bytes, not characters. */
export function fileBytes(file: string) {
  return new TextEncoder().encode(file).length;
}

const STATUS_MESSAGES: Record<number, string> = {
  400: "This file is too long to check. A lesson body can have at most 100,000 characters.",
  413: "This file is too large to check (256 KB at most).",
  429: "Too many checks from this connection. Wait a minute and try again.",
  503: "The check is unavailable for a moment. Try again shortly.",
};

/** What a failed check call means for the visitor. */
export function checkFailureMessage(status: number | undefined) {
  return (status !== undefined && STATUS_MESSAGES[status]) || "The check didn't work. Check your connection and try again.";
}

/** Posts the file to the check. Never throws: a refusal or a network error comes back as a message. Runs in the browser. */
export async function checkLessonFile(options: { file: string }): Promise<FormatCheckResult> {
  const { file } = options;
  if (fileBytes(file) > LESSON_FORMAT_CHECK_MAX_BYTES) return { ok: false, message: checkFailureMessage(413) };
  try {
    const response = await fetch(LESSON_FORMAT_CHECK_PATH, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ file }),
    });
    if (!response.ok) return { ok: false, message: checkFailureMessage(response.status) };
    const answer = v.safeParse(answerSchema, await response.json());
    return answer.success ? { ok: true, answer: answer.output } : { ok: false, message: checkFailureMessage(undefined) };
  } catch {
    return { ok: false, message: checkFailureMessage(undefined) };
  }
}
