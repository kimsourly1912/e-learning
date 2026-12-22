import * as v from "valibot";
import {
  categoryNameSchema,
  COVER_MAX_BYTES,
  courseDescriptionSchema,
  courseSummarySchema,
  courseTitleSchema,
  LESSON_IMAGE_MAX_BYTES,
  lessonTitleSchema,
  parseVideoLink,
  sectionTitleSchema,
} from "#shared/courses";
import { LESSON_FORMAT_CHECK_MAX_BYTES, LESSON_MINUTES_MAX, LESSON_PROBLEM_CODES, LESSON_PROBLEM_FIXES } from "#shared/documents/lesson-file";
import type { LessonProblemCode } from "#shared/documents/lesson-file";
import { PICTURE_PIXELS_MAX, PICTURE_SIDE_MAX } from "#shared/pictures";
import { EXAM_QUESTIONS_PER_TRY_MAX, EXAM_QUESTIONS_PER_TRY_MIN, questionExplanationSchema, questionInputSchema } from "#shared/questions";
import type { QuestionInput } from "#shared/questions";
import { QUIZ_QUESTIONS_MAX } from "#shared/quizzes";

// The public course file format, course/v1 (M19, decision 0056): one .zip holding course.json (the course and its
// outline, in order), one lesson/v1 file per document lesson and the images they show. This module is the contract for
// course.json: its schema, the limits, the problem codes with their fix sentences and the plain messages. The server
// unpacks the zip and checks the lesson files (server/features/courses/course-package.rules.ts and
// course-import.service.ts); pure and light (Valibot only), so the app can show the same messages.
//
// Versioning, as lesson/v1 (decision 0052): inside v1 only additions (an optional field, a problem code, an optional
// problem field, a looser limit). Removing or renaming anything, or a stricter check that makes a passing file fail, is
// course/v2, and v1 keeps being read.

export const COURSE_FORMAT = "course/v1";

/** The manifest at the top of the package. */
export const COURSE_MANIFEST_NAME = "course.json";

/** The public check (anyone, no account, rate limited): POST a course file, get its problems. Stores nothing. */
export const COURSE_FORMAT_CHECK_PATH = "/api/course-format/v1/check";

/** Folders a package may hold, beside course.json at the top. */
export const COURSE_PACKAGE_FOLDERS = ["lessons", "images"] as const;

/**
 * Limits of one course file. They keep one import inside one request: the unzip in a Worker's 128 MB, the checks
 * inside its CPU time and the writes inside one D1 batch (measured on local D1, decision 0056).
 */
export const COURSE_FILE_LIMITS = {
  /** The .zip itself; fits the multipart upload cap (MAX_UPLOAD_BODY_BYTES), so the body rule is unchanged. */
  packageBytes: 10 * 1024 * 1024,
  /** All files unpacked, counted before each file is inflated (a zip bomb stops at its headers). */
  unpackedBytes: 30 * 1024 * 1024,
  files: 300,
  manifestBytes: 512 * 1024,
  sections: 50,
  lessons: 200,
  /** One lesson file: the lesson check's request limit. */
  lessonFileBytes: LESSON_FORMAT_CHECK_MAX_BYTES,
  /** One image (cover or lesson image): today's upload limit. */
  imageBytes: LESSON_IMAGE_MAX_BYTES,
  /** Pixels of one image: on a side, and in all (decision 0076). */
  imageSide: PICTURE_SIDE_MAX,
  imagePixels: PICTURE_PIXELS_MAX,
  /** Different images used (the cover included). */
  images: 100,
  /** Each lesson stores its own copy of an image it shows, so a shared image counts once per lesson (the cover once). */
  imageUses: 300,
  questionsPerQuiz: QUIZ_QUESTIONS_MAX,
  /** Quiz and exam questions together. */
  questions: 1000,
  /** Problems one answer lists; the rest are counted. */
  problems: 50,
  /** Unused files one answer lists; the rest are counted (`moreIgnoredFiles`). */
  ignoredFiles: 50,
  /** Characters in one path inside the zip (as in course.json), so an answer naming files stays small. */
  pathLength: 300,
} as const;

// Both image limits are the same today; the cover check uses this one value.
const IMAGE_MAX_BYTES = Math.min(COVER_MAX_BYTES, COURSE_FILE_LIMITS.imageBytes);

/** A path inside the package, relative to the folder holding course.json, with `/` between folders. */
const packagePathSchema = v.pipe(
  v.string(),
  v.minLength(1, "Give a path in the course file"),
  v.maxLength(COURSE_FILE_LIMITS.pathLength, `A path has at most ${COURSE_FILE_LIMITS.pathLength} characters`),
);

const minutesSchema = v.pipe(
  v.number("Give whole minutes as a number"),
  v.integer("Use whole minutes"),
  v.minValue(1, "A lesson lasts at least 1 minute"),
  v.maxValue(LESSON_MINUTES_MAX, `A lesson lasts at most ${LESSON_MINUTES_MAX} minutes`),
);

// Questions: the shape the editor saves (questionInputSchema). `explanation` may be left out of a quiz question; an
// exam question has none (it is never shown).
type WithoutExplanation<T> = T extends unknown ? Omit<T, "explanation"> : never;
/** An exam question as course.json holds it: the editor's shape without `explanation`. */
export type ExamQuestion = WithoutExplanation<QuestionInput>;
/** A quiz question as course.json holds it: the editor's shape, `explanation` optional. */
export type QuizQuestion = ExamQuestion & { explanation?: string | null };

/** A question variant built from the editor's options; `options` is kept for "Did you mean". */
type QuestionVariant<T> = v.GenericSchema<unknown, T> & { options: readonly { entries: v.ObjectEntries }[] };

export const quizQuestionSchema = v.variant(
  "type",
  questionInputSchema.options.map((option) => v.strictObject({ ...option.entries, explanation: v.optional(questionExplanationSchema) })),
) as unknown as QuestionVariant<QuizQuestion>;

export const examQuestionSchema = v.variant(
  "type",
  questionInputSchema.options.map((option) => {
    const { explanation: _explanation, ...entries } = option.entries;
    return v.strictObject(entries);
  }),
) as unknown as QuestionVariant<ExamQuestion>;

export const documentLessonSchema = v.strictObject({
  type: v.literal("document"),
  /** A lesson/v1 file in the package. Its front matter gives the title, description and minutes. */
  file: packagePathSchema,
});

export const videoLessonSchema = v.strictObject({
  type: v.literal("video"),
  title: lessonTitleSchema,
  /** A YouTube or Vimeo link (or a bare id), read like the lesson form reads it. */
  video: v.pipe(v.string(), v.check((input) => parseVideoLink(input) !== null, "Give a YouTube or Vimeo video link")),
  minutes: minutesSchema,
});

export const quizLessonSchema = v.strictObject({
  type: v.literal("quiz"),
  title: lessonTitleSchema,
  minutes: minutesSchema,
  questions: v.pipe(
    v.array(quizQuestionSchema),
    v.minLength(1, "A quiz needs at least 1 question"),
    v.maxLength(COURSE_FILE_LIMITS.questionsPerQuiz, `A quiz has at most ${COURSE_FILE_LIMITS.questionsPerQuiz} questions`),
  ),
});

export const courseLessonSchema = v.variant("type", [documentLessonSchema, videoLessonSchema, quizLessonSchema]);

export const courseSectionSchema = v.strictObject({
  title: sectionTitleSchema,
  /** In order. A section may have no lessons yet. */
  lessons: v.array(courseLessonSchema),
  /** Exam pool questions that test this section. */
  examQuestions: v.optional(v.array(examQuestionSchema)),
});

/** course.json. Strict: an unknown field is refused. No ids, slugs, versions or status: every import is a new draft. */
export const courseManifestSchema = v.strictObject({
  format: v.literal(COURSE_FORMAT),
  title: courseTitleSchema,
  summary: v.optional(courseSummarySchema),
  description: v.optional(courseDescriptionSchema),
  /** One of the author's categories, matched by name with case ignored. No match: the draft has none. */
  category: v.optional(categoryNameSchema),
  /** An image in the package (PNG, JPEG or WebP). */
  cover: v.optional(packagePathSchema),
  examQuestionsPerTry: v.optional(v.pipe(
    v.number("Give a number"),
    v.integer("Use a whole number"),
    v.minValue(EXAM_QUESTIONS_PER_TRY_MIN, `At least ${EXAM_QUESTIONS_PER_TRY_MIN} questions per try`),
    v.maxValue(EXAM_QUESTIONS_PER_TRY_MAX, `At most ${EXAM_QUESTIONS_PER_TRY_MAX} questions per try`),
  )),
  /** In order. At least one. */
  sections: v.pipe(v.array(courseSectionSchema), v.minLength(1, "A course needs at least 1 section")),
});

export type CourseManifest = v.InferOutput<typeof courseManifestSchema>;
export type CourseSection = v.InferOutput<typeof courseSectionSchema>;
export type CourseLesson = v.InferOutput<typeof courseLessonSchema>;

/** Problems with the package and course.json, on top of a lesson file's own codes (LESSON_PROBLEM_CODES). */
export const COURSE_FILE_PROBLEM_CODES = [
  /** Not a zip, a damaged zip, or a path that isn't allowed (`..`, a leading `/`, a backslash, another folder). */
  "PACKAGE_INVALID",
  /** The .zip is over the size limit. */
  "PACKAGE_TOO_LARGE",
  /** No course.json at the top of the folder. */
  "MANIFEST_MISSING",
  /** course.json isn't valid JSON, or isn't one JSON object. */
  "MANIFEST_INVALID",
  /** `format` isn't `course/v1`. */
  "FORMAT_UNSUPPORTED",
  /** A field that isn't in the format (a typo like `tittle`, or `id`, `slug`, `status`). */
  "FIELD_NOT_ALLOWED",
  /** A required field is missing. */
  "FIELD_MISSING",
  /** A field's value breaks its rule. */
  "FIELD_INVALID",
  /** A path in course.json or a lesson file names a file that isn't in the package. */
  "FILE_MISSING",
  /** An image that isn't a PNG, JPEG or WebP (by its bytes), or is over the image size or pixel limit. */
  "IMAGE_INVALID",
  /** One of COURSE_FILE_LIMITS is passed. */
  "LIMIT_EXCEEDED",
] as const;
export type CourseFileProblemCode = (typeof COURSE_FILE_PROBLEM_CODES)[number];

/** Every code a course check can give: the course codes, then the lesson file codes not already among them. */
export const COURSE_PROBLEM_CODES = [
  ...COURSE_FILE_PROBLEM_CODES,
  ...LESSON_PROBLEM_CODES.filter((code) => !(COURSE_FILE_PROBLEM_CODES as readonly string[]).includes(code)),
] as unknown as readonly [CourseFileProblemCode | LessonProblemCode, ...(CourseFileProblemCode | LessonProblemCode)[]];
export type CourseProblemCode = CourseFileProblemCode | LessonProblemCode;

const MB = 1024 * 1024;
const megabytes = (bytes: number) => `${Math.round(bytes / MB)} MB`;
const kilobytes = (bytes: number) => `${Math.round(bytes / 1024)} KB`;
const IMAGE_PIXEL_WORDS = `${PICTURE_SIDE_MAX.toLocaleString("en-US")} pixels on a side and ${PICTURE_PIXELS_MAX / 1_000_000} million in all`;

/**
 * How to fix each course code, one sentence an author or an AI agent can act on. Published in the manifest, llms.txt
 * and SKILL.md. A problem in a lesson file (`file` ends in .md) with a lesson code uses LESSON_PROBLEM_FIXES instead.
 */
export const COURSE_PROBLEM_FIXES: Record<CourseFileProblemCode, string> = {
  PACKAGE_INVALID: "Zip the course folder again: course.json at the top, lesson files under lessons/, images under images/, no other folders, no .. or absolute paths.",
  PACKAGE_TOO_LARGE: `Keep the .zip under ${megabytes(COURSE_FILE_LIMITS.packageBytes)}: import the lessons first and add large images in the editor.`,
  MANIFEST_MISSING: "Put course.json at the top of the course folder (or inside the one folder the zip holds).",
  MANIFEST_INVALID: "Make course.json one valid JSON object (check commas and quotes near the line given).",
  FORMAT_UNSUPPORTED: `Set "format": "${COURSE_FORMAT}", the only course format this site reads.`,
  FIELD_NOT_ALLOWED: "Remove the field, or fix its spelling: each object takes only the fields the manifest lists (no ids, slugs or status).",
  FIELD_MISSING: "Add the required field the message names.",
  FIELD_INVALID: "Give the field a value that fits its rule in the manifest (the message says the rule).",
  FILE_MISSING: "Add the file at that path, or fix the path: paths start at the folder holding course.json; a lesson file's images are relative to the lesson file (../images/a.png).",
  IMAGE_INVALID: `Use a PNG, JPEG or WebP image up to ${megabytes(IMAGE_MAX_BYTES)}, at most ${IMAGE_PIXEL_WORDS}.`,
  LIMIT_EXCEEDED: "Split the course or make the part smaller: the message names the limit.",
};

/** The fix sentence for a problem: lesson codes in a lesson file use the lesson format's own fixes. */
export function courseProblemFix(problem: { code: CourseProblemCode; file?: string }) {
  const { code, file } = problem;
  const inLessonFile = file !== undefined && file.endsWith(".md");
  if (inLessonFile && Object.hasOwn(LESSON_PROBLEM_FIXES, code)) return LESSON_PROBLEM_FIXES[code as LessonProblemCode];
  if (Object.hasOwn(COURSE_PROBLEM_FIXES, code)) return COURSE_PROBLEM_FIXES[code as CourseFileProblemCode];
  return LESSON_PROBLEM_FIXES[code as LessonProblemCode];
}

/**
 * One problem in a course file. `file` is the file in the package it is in (left out for the package itself),
 * `where` names the place in course.json by section, lesson and question number and title (never an id or slug),
 * `element` and `detail` are a lesson file problem's tag and value, `line` is a line in that file. `message` is one
 * plain English sentence with all of it.
 */
export const courseFileProblemSchema = v.object({
  code: v.picklist(COURSE_PROBLEM_CODES),
  file: v.optional(v.string()),
  where: v.optional(v.string()),
  element: v.optional(v.string()),
  detail: v.optional(v.string()),
  line: v.optional(v.number()),
  message: v.string(),
});
export type CourseFileProblem = v.InferOutput<typeof courseFileProblemSchema>;

/** The first `COURSE_FILE_LIMITS.problems` problems, and how many more there are (left out when none). */
export function limitProblems(problems: readonly CourseFileProblem[]) {
  const shown = problems.slice(0, COURSE_FILE_LIMITS.problems);
  const more = problems.length - shown.length;
  return more > 0 ? { problems: shown, moreProblems: more } : { problems: shown };
}

/** The first `COURSE_FILE_LIMITS.ignoredFiles` unused files, and how many more there are (left out when none). */
export function limitIgnoredFiles(files: readonly string[]) {
  const shown = files.slice(0, COURSE_FILE_LIMITS.ignoredFiles);
  const more = files.length - shown.length;
  return more > 0 ? { ignoredFiles: shown, moreIgnoredFiles: more } : { ignoredFiles: shown };
}

interface DistanceOptions {
  a: string;
  b: string;
}

/** Edit distance, for "Did you mean". Short names only, so the simple table is fine. */
function distance(options: DistanceOptions) {
  const { a, b } = options;
  const row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    let previous = row[0]!;
    row[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const saved = row[j]!;
      row[j] = Math.min(row[j]! + 1, row[j - 1]! + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1));
      previous = saved;
    }
  }
  return row[b.length]!;
}

interface ClosestNameOptions {
  name: string;
  candidates: readonly string[];
}

/** The allowed name closest to a refused one: same letters in another case, a prefix, or at most 2 edits away. */
export function closestName(options: ClosestNameOptions) {
  const { name, candidates } = options;
  const wanted = name.trim().toLowerCase();
  if (wanted.length === 0) return null;
  const sameCase = candidates.find((candidate) => candidate.toLowerCase() === wanted);
  if (sameCase) return sameCase;
  const prefix = wanted.length >= 3 ? candidates.find((candidate) => candidate.toLowerCase().startsWith(wanted)) : undefined;
  if (prefix) return prefix;
  let best: { name: string; score: number } | null = null;
  for (const candidate of candidates) {
    const score = distance({ a: wanted, b: candidate.toLowerCase() });
    if (score <= 2 && (!best || score < best.score)) best = { name: candidate, score };
  }
  return best?.name ?? null;
}

interface ShownOptions {
  value: unknown;
  max?: number;
}

/** Shortens a value shown back in a message. */
function shown(options: ShownOptions) {
  const { value, max = 60 } = options;
  const text = typeof value === "string" ? value : JSON.stringify(value) ?? String(value);
  return text.length > max ? `${text.slice(0, max - 3)}...` : text;
}

type Raw = Record<string, unknown>;
const isObject = (value: unknown): value is Raw => typeof value === "object" && value !== null && !Array.isArray(value);
const titled = (label: string, title: unknown) => (typeof title === "string" && title.trim() !== "" ? `${label} “${shown({ value: title.trim() })}”` : label);

/** Where a course.json path points, by number and title: "Section 2 “Basics”, lesson 3 “Select”, question 2". */
export function placeOf(options: { path: readonly (string | number)[]; manifest: unknown }) {
  const { path, manifest } = options;
  const parts: string[] = [];
  let node: unknown = manifest;
  for (let index = 0; index < path.length; index += 1) {
    const key = path[index];
    const next = path[index + 1];
    if (typeof next !== "number" || !isObject(node)) break;
    const list = node[key as string];
    const item = Array.isArray(list) ? list[next] : undefined;
    const number = next + 1;
    if (key === "sections") parts.push(titled(`Section ${number}`, isObject(item) ? item.title : undefined));
    else if (key === "lessons") {
      const title = isObject(item) ? (item.title ?? (typeof item.file === "string" ? item.file : undefined)) : undefined;
      parts.push(titled(`lesson ${number}`, title));
    } else if (key === "questions") parts.push(`question ${number}`);
    else if (key === "examQuestions") parts.push(`exam question ${number}`);
    else if (key === "choices") parts.push(`choice ${number}`);
    else if (key === "pairs") parts.push(`pair ${number}`);
    else if (key === "acceptedAnswers") parts.push(`accepted answer ${number}`);
    else if (key === "items") parts.push(`step ${number}`);
    else break;
    node = item;
    index += 1;
  }
  return parts.length > 0 ? parts.join(", ") : "The course";
}

/** The field names an object at a course.json path may hold, for "Did you mean". */
function fieldsAt(options: { path: readonly (string | number)[]; manifest: unknown }) {
  const { path, manifest } = options;
  const keys = path.filter((key): key is string => typeof key === "string");
  const last = keys.at(-1);
  let node: unknown = manifest;
  for (const key of path) node = isObject(node) || Array.isArray(node) ? (node as Raw)[key as string] : undefined;
  const type = isObject(node) ? node.type : undefined;
  const optionFields = (options: readonly { entries: v.ObjectEntries }[]) => {
    const match = options.find((option) => (option.entries.type as { literal?: unknown } | undefined)?.literal === type);
    return [...new Set((match ? [match] : options).flatMap((option) => Object.keys(option.entries)))];
  };
  if (keys.length === 0) return Object.keys(courseManifestSchema.entries);
  if (last === "sections") return Object.keys(courseSectionSchema.entries);
  if (last === "lessons") return optionFields(courseLessonSchema.options);
  if (last === "questions") return optionFields(quizQuestionSchema.options);
  if (last === "examQuestions") return optionFields(examQuestionSchema.options);
  if (last === "choices") return ["text", "correct"];
  if (last === "pairs") return ["left", "right"];
  return [];
}

const TYPE_WORDS: Record<string, string> = {
  string: "text in quotes",
  number: "a number",
  boolean: "true or false",
  array: "a list in [ ]",
  object: "an object in { }",
  strict_object: "an object in { }",
};

/** An unknown field, with the closest allowed name when one is close. */
function notAllowed(options: { path: readonly (string | number)[]; name: string; manifest: unknown }): CourseFileProblem {
  const { path, name, manifest } = options;
  const where = placeOf({ path, manifest });
  const suggestion = closestName({ name, candidates: fieldsAt({ path, manifest }) });
  const message = `${where}: "${shown({ value: name })}" isn't a field.${suggestion ? ` Did you mean "${suggestion}"?` : ""}`;
  return { code: "FIELD_NOT_ALLOWED", file: COURSE_MANIFEST_NAME, where, detail: name, message };
}

/** Lists that hold objects with their own fields. */
const NESTED_LISTS = ["sections", "lessons", "questions", "examQuestions", "choices", "pairs"];

/**
 * Every unknown field in course.json, in file order. Valibot's strict objects stop at an object's first unknown key, so
 * the walk lists them all (one answer should list everything to fix).
 */
function unknownFields(manifest: unknown) {
  const problems: CourseFileProblem[] = [];
  interface VisitOptions {
    node: unknown;
    path: (string | number)[];
  }

  function visit(options: VisitOptions) {
    const { node, path } = options;
    if (!isObject(node)) return;
    const allowed = fieldsAt({ path, manifest });
    for (const [key, value] of Object.entries(node)) {
      if (!allowed.includes(key)) problems.push(notAllowed({ path, name: key, manifest }));
      else if (NESTED_LISTS.includes(key) && Array.isArray(value)) value.forEach((item, index) => visit({
        node: item,
        path: [...path, key, index],
      }));
    }
  }
  visit({ node: manifest, path: [] });
  return problems;
}

/** One course.json problem from a Valibot issue, with its place and a plain message. */
function problemFromIssue(options: { issue: v.BaseIssue<unknown>; manifest: unknown }): CourseFileProblem {
  const { issue, manifest } = options;
  const path = (issue.path ?? []).map((item) => item.key as string | number);
  const field = path.at(-1);
  const parent = typeof field === "string" ? path.slice(0, -1) : path;
  const where = placeOf({ path: parent, manifest });
  const base = { file: COURSE_MANIFEST_NAME, where };
  const name = typeof field === "string" ? field : undefined;

  if (issue.type === "strict_object" && issue.input !== undefined && name !== undefined) {
    return notAllowed({ path: parent, name, manifest });
  }
  if (issue.input === undefined && name !== undefined) {
    return { ...base, code: "FIELD_MISSING", detail: name, message: `${where}: "${name}" is missing.` };
  }
  if (name === "format" && path.length === 1) {
    return { ...base, code: "FORMAT_UNSUPPORTED", detail: shown({ value: issue.input }), message: `course.json says format ${shown({
      value: issue.input,
    })}. This site reads ${COURSE_FORMAT}.` };
  }
  if (issue.type === "variant" && name === "type") {
    const allowed = String(issue.expected ?? "").replace(/[()"]/g, "").split(" | ").join(", ");
    return { ...base, code: "FIELD_INVALID", detail: name, message: `${where}: "type" must be one of ${allowed}.` };
  }
  const typeWord = issue.kind === "schema" ? TYPE_WORDS[issue.type] : undefined;
  const rule = typeWord ? `must be ${typeWord}` : issue.message.replace(/\.$/, "");
  const label = name ? `"${name}"` : "";
  const message = typeWord ? `${where}: ${label ? `${label} ` : ""}${rule}.` : `${where}: ${label ? `${label}: ` : ""}${rule}.`;
  return { ...base, code: "FIELD_INVALID", ...(name ? { detail: name } : {}), message };
}

export interface ReadCourseManifestResult {
  /** The checked manifest, when it has no problems. */
  manifest: CourseManifest | null;
  /** The parsed JSON, even when it has problems (for best-effort checks of the files it names). Null if not JSON. */
  raw: unknown;
  problems: CourseFileProblem[];
}

interface JsonErrorLineOptions {
  text: string;
  error: unknown;
}

/** The 1-based line of a JSON.parse error, when the engine says where it is. */
function jsonErrorLine(options: JsonErrorLineOptions) {
  const { text, error } = options;
  const message = error instanceof Error ? error.message : "";
  const line = /line (\d+)/.exec(message);
  if (line) return Number(line[1]);
  const position = /position (\d+)/.exec(message);
  if (!position) return undefined;
  return text.slice(0, Number(position[1])).split("\n").length;
}

function limit(options: { where?: string; message: string }): CourseFileProblem {
  return { code: "LIMIT_EXCEEDED", file: COURSE_MANIFEST_NAME, ...options };
}

/** Counts the outline in raw JSON before the schema runs, so an oversized file stops early with a clear limit. */
function countLimits(raw: unknown): CourseFileProblem[] {
  if (!isObject(raw) || !Array.isArray(raw.sections)) return [];
  const problems: CourseFileProblem[] = [];
  const sections = raw.sections as unknown[];
  if (sections.length > COURSE_FILE_LIMITS.sections) {
    problems.push(limit({ message: `The course has ${sections.length} sections. One import takes at most ${COURSE_FILE_LIMITS.sections}.` }));
  }
  let lessons = 0;
  let questions = 0;
  sections.forEach((section, sectionIndex) => {
    if (!isObject(section)) return;
    const sectionLessons = Array.isArray(section.lessons) ? section.lessons : [];
    lessons += sectionLessons.length;
    if (Array.isArray(section.examQuestions)) questions += section.examQuestions.length;
    sectionLessons.forEach((lesson: unknown, lessonIndex: number) => {
      if (!isObject(lesson) || !Array.isArray(lesson.questions)) return;
      questions += lesson.questions.length;
      if (lesson.questions.length > COURSE_FILE_LIMITS.questionsPerQuiz) {
        const where = placeOf({ path: ["sections", sectionIndex, "lessons", lessonIndex], manifest: raw });
        problems.push(limit({ where, message: `${where} has ${lesson.questions.length} questions. A quiz has at most ${COURSE_FILE_LIMITS.questionsPerQuiz}.` }));
      }
    });
  });
  if (lessons > COURSE_FILE_LIMITS.lessons) {
    problems.push(limit({ message: `The course has ${lessons} lessons. One import takes at most ${COURSE_FILE_LIMITS.lessons}.` }));
  }
  if (questions > COURSE_FILE_LIMITS.questions) {
    problems.push(limit({ message: `The course has ${questions.toLocaleString("en-US")} questions. One import takes at most ${COURSE_FILE_LIMITS.questions.toLocaleString("en-US")}.` }));
  }
  return problems;
}

/**
 * Reads course.json: JSON, then the outline limits, then the strict schema. Every problem is listed (the schema
 * collects all its issues), each with its place and a plain message.
 */
export function readCourseManifest(options: { text: string }): ReadCourseManifestResult {
  const text = options.text.startsWith("\uFEFF") ? options.text.slice(1) : options.text;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    const line = jsonErrorLine({ text, error });
    const message = `course.json is not valid JSON${line ? ` (line ${line})` : ""}.`;
    return { manifest: null, raw: null, problems: [{ code: "MANIFEST_INVALID", file: COURSE_MANIFEST_NAME, ...(line ? { line } : {}), message }] };
  }
  if (!isObject(raw)) {
    return { manifest: null, raw: null, problems: [{ code: "MANIFEST_INVALID", file: COURSE_MANIFEST_NAME, message: "course.json must be one JSON object { ... }." }] };
  }
  if (raw.format !== undefined && raw.format !== COURSE_FORMAT) {
    const detail = shown({ value: raw.format });
    return { manifest: null, raw, problems: [{ code: "FORMAT_UNSUPPORTED", file: COURSE_MANIFEST_NAME, detail, message: `course.json says format ${detail}. This site reads ${COURSE_FORMAT}.` }] };
  }
  const limits = countLimits(raw);
  if (limits.length > 0) return { manifest: null, raw, problems: limits };

  const checked = v.safeParse(courseManifestSchema, raw);
  if (checked.success) return { manifest: checked.output, raw, problems: [] };
  const issues = checked.issues.map((issue) => problemFromIssue({ issue, manifest: raw }));
  return { manifest: null, raw, problems: [...unknownFields(raw), ...issues.filter((problem) => problem.code !== "FIELD_NOT_ALLOWED")] };
}

/** Plain size words for messages ("14 MB", "300 KB"). */
export function sizeWords(bytes: number) {
  return bytes >= MB ? `${(bytes / MB).toFixed(1).replace(/\.0$/, "")} MB` : kilobytes(bytes);
}

/** The lesson file limits a package states, in words, for messages. */
export const COURSE_LIMIT_WORDS = {
  lessonFile: kilobytes(COURSE_FILE_LIMITS.lessonFileBytes),
  image: megabytes(IMAGE_MAX_BYTES),
  imagePixels: IMAGE_PIXEL_WORDS,
  package: megabytes(COURSE_FILE_LIMITS.packageBytes),
  unpacked: megabytes(COURSE_FILE_LIMITS.unpackedBytes),
  manifest: kilobytes(COURSE_FILE_LIMITS.manifestBytes),
} as const;
