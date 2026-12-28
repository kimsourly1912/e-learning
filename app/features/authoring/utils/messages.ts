import * as v from "valibot";
import type { PublishProblem } from "#shared/courses";
import type { DocumentProblem, DocumentProblemCode } from "#shared/documents";
import type { LessonFileProblem, LessonFileProblemCode } from "#shared/documents/lesson-file";

// Messages for the author procedures' error codes (server/features/courses/courses.errors.ts and shared codes).

const MESSAGES: Record<string, string> = {
  VERSION_CONFLICT: "This changed in another tab or window.",
  CATEGORY_NAME_TAKEN: "A category with that name already exists.",
  CATEGORY_IN_USE: "A course uses this category. Move its courses to another category first.",
  CATEGORY_NOT_FOUND: "That category no longer exists. Pick another one.",
  CATEGORY_REQUIRED: "A published course needs a category.",
  COURSE_NOT_FOUND: "This course no longer exists.",
  SECTION_NOT_FOUND: "That section no longer exists. Reload the page.",
  LESSON_NOT_FOUND: "This lesson no longer exists.",
  INVALID_STATE: "The course was published, unpublished or changed in another tab or window. Reload the page.",
  COURSE_HAS_LEARNERS: "Learners have used this course. You can keep it archived.",
  LESSON_FIELDS_DONT_FIT: "That doesn't fit this lesson type.",
  FILE_TYPE_NOT_ALLOWED: "This file type is not allowed. Use PNG, JPEG or WebP images, or a PDF.",
  IMAGE_TOO_MANY_PIXELS: "This picture has too many pixels. Use a smaller one.",
  IMAGE_LINK_NOT_ALLOWED: "This link can't be used. Use a public https:// link to a picture.",
  IMAGE_LINK_UNREACHABLE: "The picture couldn't be read from this link. The site may block it: save the picture, then upload it.",
  IMAGE_LINK_TOO_LARGE: "The picture at this link is over 2 MB. Use a smaller one.",
  IMAGE_LINK_NOT_IMAGE: "This link doesn't open a PNG, JPEG or WebP picture. Right-click the picture and copy its image address.",
  PHOTO_SEARCH_OFF: "Photo search isn't set up yet: the site needs a Pexels API key.",
  PHOTO_SEARCH_BUSY: "Photo search has reached its limit for now. Try again in an hour, or upload a picture.",
  PHOTO_SEARCH_FAILED: "Photo search didn't work. Try again, or upload a picture.",
  PAYLOAD_TOO_LARGE: "That is too large to send. Files can be at most 2 MB (images) or 10 MB (PDFs).",
  DOCUMENT_TOO_LARGE: "The document is too large. Split it into two lessons.",
  DOCUMENT_INVALID: "The document has parts that aren't allowed, so nothing was saved. They are listed under the text.",
  IMAGE_MISSING: "An image in this document is no longer stored, because it was left unsaved for over 7 days. Delete it, upload it again, then save.",
  QUESTION_NOT_FOUND: "That question no longer exists. The list was reloaded.",
  QUESTION_FIELDS_DONT_FIT: "That doesn't fit this question. Exam questions have no explanation.",
  LESSON_NOT_QUIZ: "Questions can only be added to a quiz lesson.",
  QUIZ_FULL: "A quiz holds at most 100 questions. Split it into two quiz lessons.",
  EXAM_POOL_TOO_SMALL: "The course is live, so its exam pool can't hold fewer than twice the questions per try. Add questions first.",
  COURSE_FILE_INVALID: "The course file has problems.",
  COURSE_NOT_READY: "The course isn't ready to publish yet. See the list of what is missing.",
  COURSE_TAKEN_DOWN: "This course was taken down, so it can't be published or deleted until it is restored.",
  COURSE_ARCHIVED: "This course is archived. Restore it to change it.",
  UPDATE_NOT_STARTED: "This course is published. Start an update to edit it.",
  UPDATE_ALREADY_OPEN: "This course already has an update in progress. The page was reloaded.",
  UPDATE_NOT_FOUND: "This update was already published or discarded.",
  VALIDATION_FAILED: "Check the fields and try again.",
  UNAUTHENTICATED: "Your session ended. Sign in again.",
  FORBIDDEN: "This area is for authors only.",
  RATE_LIMITED: "Too many requests. Wait a minute and try again.",
};

export function authoringErrorMessage(code: string) {
  return MESSAGES[code] ?? "Something went wrong. Try again.";
}

/**
 * Why the exam switch refused to turn on (409 EXAM_POOL_TOO_SMALL), in plain words, from the pool size and minimum the
 * server sent. Without the numbers it still says what to do.
 */
export function examSwitchOnRefusedMessage(shortfall: { size: number; minimum: number } | undefined) {
  if (!shortfall) return "The exam can't be turned on yet because its question pool is too small. Add questions, then try again.";
  const { size, minimum } = shortfall;
  const missing = Math.max(0, minimum - size);
  return `The exam can't be turned on yet. The pool has ${size} ${size === 1 ? "question" : "questions"} and needs at least ${minimum}. Add ${missing} more, then try again.`;
}

interface UploadProblemOptions {
  schema: v.GenericSchema<File>;
  file: File;
}

/**
 * Why a picked file can't be uploaded (too large or the wrong type), from the schema the server checks it with, or
 * null when it may be sent. Checking first saves sending a file the server would refuse with a generic error.
 */
export function uploadProblem(options: UploadProblemOptions) {
  const { schema, file } = options;
  const result = v.safeParse(schema, file);
  return result.success ? null : (result.issues[0]?.message ?? authoringErrorMessage("VALIDATION_FAILED"));
}

const PUBLISH_PROBLEM_MESSAGES: Record<PublishProblem, string> = {
  CATEGORY_MISSING: "Choose a category.",
  NO_LESSONS: "Add at least one lesson.",
  QUIZ_WITHOUT_QUESTIONS: "Every quiz lesson needs at least one question.",
  EXAM_POOL_TOO_SMALL: "The final exam pool needs at least twice the questions per try.",
};

const PUBLISH_CHECK_DONE_MESSAGES: Record<PublishProblem, string> = {
  CATEGORY_MISSING: "A category is chosen.",
  NO_LESSONS: "The course has lessons.",
  QUIZ_WITHOUT_QUESTIONS: "Every quiz has questions.",
  EXAM_POOL_TOO_SMALL: "The final exam pool is full.",
};

/** The publish check, worded as done: the course no longer has this problem. */
export function publishCheckDoneMessage(problem: PublishProblem) {
  return PUBLISH_CHECK_DONE_MESSAGES[problem];
}

/** Beside a Publish button that is off because the admin took the course down (M28). */
export const TAKEN_DOWN_PUBLISH = "You can't publish this course until the admin restores it.";

/** What the author must still do before publishing (codes from the server's publish rules). */

export function publishProblemMessage(problem: PublishProblem) {
  return PUBLISH_PROBLEM_MESSAGES[problem];
}

const DOCUMENT_PROBLEM_MESSAGES: Record<DocumentProblemCode, string> = {
  ELEMENT_NOT_ALLOWED: "isn't allowed here.",
  HEADING_LEVEL_NOT_ALLOWED: "A heading can go from ## to ####.",
  ATTRIBUTE_NOT_ALLOWED: "doesn't take this setting.",
  ATTRIBUTE_INVALID: "has a setting with a wrong value.",
  ATTRIBUTE_MISSING: "needs a setting that is missing.",
  LINK_NOT_ALLOWED: "A link can start with https://, http://, mailto: or /courses/, or be #heading-name for a heading on this page.",
  IMAGE_NOT_ALLOWED: "An image can only be one uploaded to this lesson.",
  IMAGE_NOT_UPLOADED: "This image is a file path. Upload the image in the editor, then insert it.",
  IMAGE_ALT_MISSING: "An image needs a description between the brackets: ![description](…).",
  IMAGE_ALT_PLACEHOLDER: "Replace \"Describe the image\" with a short description of what the image shows.",
  CODE_LANGUAGE_NOT_ALLOWED: "This code language isn't on the list. Use text for plain code.",
  FRONT_MATTER_IN_BODY: "The text starts with a lesson file's front matter (---, format: ...). Use Import .md to read a lesson file.",
};

/** One line for a problem the server found in the Markdown, for the list under the editor. */
export function documentProblemMessage(problem: DocumentProblem) {
  const message = DOCUMENT_PROBLEM_MESSAGES[problem.code];
  const subject = problem.code === "ELEMENT_NOT_ALLOWED" || problem.code.startsWith("ATTRIBUTE_") ? `"${problem.element}" ` : "";
  return `${subject}${message}`;
}

/** What each field of a lesson file expects, for FIELD_INVALID (the rules are in docs: lessonFrontMatterSchema). */
const FIELD_HINTS: Record<string, string> = {
  title: "1 to 120 characters",
  description: "up to 160 characters",
  minutes: "a whole number from 1 to 1440",
  version: "a whole number, 1 or more",
};

/** The fields a lesson file takes (slug is read and ignored, so it is never "not allowed"). */
const FILE_FIELDS = ["format", "title", "description", "minutes", "version"] as const;

interface DistanceOptions {
  a: string;
  b: string;
}

/** Edit distance, for suggesting the field an author probably meant. Short words only, so the plain version is fine. */
function distance(options: DistanceOptions) {
  const { a, b } = options;
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    for (let j = 1; j <= b.length; j += 1) {
      row[j] = Math.min(previous[j]! + 1, row[j - 1]! + 1, previous[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    previous = row;
  }
  return previous[b.length]!;
}

/** The lesson field closest to a misspelt one (`titel`, `minute`, `Title`, `desc`), or null when none is close. */
export function closestFileField(name: string) {
  const wanted = name.trim().toLowerCase();
  if (wanted.length === 0) return null;
  const prefix = wanted.length >= 3 ? FILE_FIELDS.find((field) => field.startsWith(wanted)) : undefined;
  if (prefix) return prefix;
  let best: { field: string; score: number } | null = null;
  for (const field of FILE_FIELDS) {
    const score = distance({ a: wanted, b: field });
    if (score <= 2 && (!best || score < best.score)) best = { field, score };
  }
  return best?.field ?? null;
}

function notAllowedMessage(detail: string | undefined) {
  if (!detail) return "This line isn't a lesson field. A lesson file can use format, title, description, minutes and version.";
  const suggestion = closestFileField(detail);
  return suggestion
    ? `"${detail}" isn't a lesson field. Did you mean "${suggestion}"?`
    : `"${detail}" isn't a lesson field. A lesson file can use format, title, description, minutes and version.`;
}

const FILE_PROBLEM_MESSAGES: Record<LessonFileProblemCode, (detail: string | undefined) => string> = {
  FORMAT_MISSING: () => "The file must start with front matter: a --- line, format: lesson/v1, title: ..., then a --- line.",
  FORMAT_UNSUPPORTED: (detail) => `The format line must say lesson/v1${detail ? `; this file says ${detail}` : ""}.`,
  FRONT_MATTER_INVALID: (detail) => `The front matter can't be read${detail ? `: ${detail}` : ". Write one key: value per line"}.`,
  FIELD_NOT_ALLOWED: notAllowedMessage,
  FIELD_MISSING: (detail) => `The "${detail ?? "required"}" line is missing. Add it to the front matter.`,
  FIELD_INVALID: (detail) => `The "${detail ?? "field"}" line doesn't fit${detail && FIELD_HINTS[detail] ? `: use ${FIELD_HINTS[detail]}` : ""}.`,
};

/** One line for a front matter problem of a lesson file being imported, with its line number. */
export function lessonFileProblemMessage(problem: LessonFileProblem) {
  const message = (FILE_PROBLEM_MESSAGES as Record<string, (detail: string | undefined) => string>)[problem.code]?.(problem.detail);
  // No code is ever shown to an author.
  const text = message ?? "Something in the front matter isn't right.";
  return problem.line === undefined ? text : `Line ${problem.line}: ${text}`;
}
