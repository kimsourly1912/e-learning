// The public course format files (M19, decision 0056), made from the course/v1 schema, its limits and problem codes,
// so what agents read can't drift from what the server checks. `pnpm format:build` writes them with the lesson format
// files (scripts/lesson-format-build.ts); test/unit/course-format-files.test.ts fails when a committed copy differs
// from a fresh build. Pure: takes the site address and the rate limit, returns each file's path and content.
import { toJsonSchema } from "@valibot/to-json-schema";
import { COURSE_API_SKILL_FILE, courseApiSkill } from "./course-api-files.ts";
import {
  COURSE_FILE_LIMITS,
  COURSE_FILE_PROBLEM_CODES,
  COURSE_FORMAT,
  COURSE_FORMAT_CHECK_PATH,
  COURSE_LIMIT_WORDS,
  COURSE_MANIFEST_NAME,
  COURSE_PROBLEM_FIXES,
  courseManifestSchema,
} from "#shared/documents/course-file";
import { LESSON_FORMAT, writeLessonFile } from "#shared/documents/lesson-file";
import { EXAM_QUESTIONS_PER_TRY_DEFAULT } from "#shared/questions";

/** Where each file is written, from the repository root. Served from public/ at the same path without `public`. */
export const COURSE_FORMAT_FILES = {
  manifest: "public/course-format/v1.json",
  schema: "public/course-format/course.schema.json",
  example: "public/course-format/example",
} as const;

/** The lesson format's manifest, which a course file's lesson files follow. */
const LESSON_MANIFEST = "public/lesson-format/v1.json";

/** A 1 x 1 PNG: the example's cover and lesson image (a real image, so the check and an import pass). */
const EXAMPLE_PNG = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="), (char) => char.charCodeAt(0));

const served = (siteUrl: string, path: string) => `${siteUrl}/${path.replace(/^public\//, "")}`;

/**
 * course.json as JSON Schema, from the one Valibot schema the server uses. `trim` and `check` (a YouTube or Vimeo
 * link, choices that read the same, the one correct choice of a single question) have no JSON Schema form: said in
 * $comment, and the check endpoint is the authority.
 */
export function courseJsonSchema() {
  const schema = toJsonSchema(courseManifestSchema, { errorMode: "throw", ignoreActions: ["trim", "check"] });
  return {
    $id: "course/v1",
    ...schema,
    $comment: "Lengths count after spaces at the ends are trimmed. Not shown here: video must be a YouTube or Vimeo link; a single question has exactly one correct choice, a multi question at least one; choices, answers, pairs and steps must read differently. The check endpoint is the authority.",
  };
}

interface CheckLimits {
  requestBytes: number;
  callsPerMinutePerIp: number;
  maxProblems: number;
}

function manifest(options: { siteUrl: string; limits: CheckLimits }) {
  const { siteUrl, limits } = options;
  return {
    format: COURSE_FORMAT,
    version: COURSE_FORMAT,
    about: `A course file is a .zip of one folder: ${COURSE_MANIFEST_NAME} at the top (the course and its outline, in order), one ${LESSON_FORMAT} Markdown file per document lesson under lessons/, and the images under images/. An import always makes a new draft course; it never changes an existing one.`,
    versioning: `Inside ${COURSE_FORMAT} there are only additions: a new optional field, problem code, optional problem field or a looser limit. Anything that would make a passing file fail becomes course/v2.`,
    check: {
      method: "POST",
      url: `${siteUrl}${COURSE_FORMAT_CHECK_PATH}`,
      request: "the .zip itself as the body, content-type application/zip",
      response: `{ ok, format, course, problems: [{ code, file?, where?, element?, detail?, line?, message }], moreProblems?, ignoredFiles, moreIgnoredFiles? } (at most ${limits.maxProblems} problems and ${COURSE_FILE_LIMITS.ignoredFiles} unused files; moreProblems and moreIgnoredFiles count the rest; ignoredFiles is empty while there are problems)`,
      limits,
      account: "none; stores nothing",
    },
    package: {
      layout: [`${COURSE_MANIFEST_NAME} at the top`, "lessons/ for lesson files", "images/ for the cover and lesson images"],
      wrapperFolder: "A zip holding one folder (as right-click > Compress makes it) is read as that folder.",
      refused: `Paths with .., a leading /, a backslash, a folder other than lessons/ and images/, more than ${COURSE_FILE_LIMITS.pathLength} characters, or the same name twice.`,
      skipped: "Folders, __MACOSX/ and .DS_Store.",
      ignored: "Files no path in the course names are ignored; the answer lists them so a typo in a path is easy to spot. It lists none while the file has problems: the check stops early then, so it cannot tell which files are unused.",
      paths: `Paths in ${COURSE_MANIFEST_NAME} start at the folder holding it (lessons/01-intro.md, images/cover.png).`,
    },
    courseJson: {
      schema: served(siteUrl, COURSE_FORMAT_FILES.schema),
      rules: `Strict: an unknown field is refused, with the closest field suggested. No ids, slugs, versions or status: the site makes ids and every import is a draft. category is matched to the author's categories by name with case ignored; no match leaves the draft without one. examQuestionsPerTry defaults to ${EXAM_QUESTIONS_PER_TRY_DEFAULT}. A course with any examQuestions has its final exam on; with none, it has no exam and its certificate comes from finishing every lesson.`,
      lessons: {
        document: `{ "type": "document", "file": "lessons/x.md" }: a ${LESSON_FORMAT} file; its front matter gives title, description and minutes.`,
        video: "{ \"type\": \"video\", \"title\", \"video\": a YouTube or Vimeo link, \"minutes\" }",
        quiz: `{ "type": "quiz", "title", "minutes", "questions": 1 to ${COURSE_FILE_LIMITS.questionsPerQuiz} } `,
      },
      questions: "single, multi, true_false, fill_blank, matching and ordering, as the schema shows. A quiz question may have an explanation (shown after a try); an exam question has none.",
    },
    lessonFiles: {
      format: LESSON_FORMAT,
      manifest: served(siteUrl, LESSON_MANIFEST),
      minutes: "Required in a course file (optional in a lesson file on its own).",
      images: "A lesson file may show an image from the course file by a path relative to itself (![What it shows](../images/a.png)). The import uploads it for that lesson. A lesson file on its own still can't carry images (IMAGE_NOT_UPLOADED).",
      imageAdvice: PICTURE_ADVICE,
      ignoredFields: "version and slug lines are ignored: an import makes a new lesson.",
    },
    limits: COURSE_FILE_LIMITS,
    problems: COURSE_FILE_PROBLEM_CODES.map((code) => ({ code, fix: COURSE_PROBLEM_FIXES[code] })),
    lessonProblems: `A problem in a lesson file uses the lesson format's codes and fixes: ${served(siteUrl, LESSON_MANIFEST)}`,
  };
}

/** Advice, not a check (decision 0076): these pictures never pass a browser, which makes the editor's ones small. */
export const PICTURE_ADVICE = "Save pictures as WebP, at most 1,600 pixels wide, under 300 KB, and without location data (a phone photo holds the place it was taken): the site stores them as they are, and readers can download them.";

/** An example quiz question of every type, as course.json holds them. */
export const EXAMPLE_QUIZ = [
  { type: "single", prompt: "Which keyword reads rows from a table?", choices: [{ text: "SELECT", correct: true }, { text: "DELETE", correct: false }, { text: "DROP", correct: false }], explanation: "SELECT only reads; it never changes data." },
  { type: "multi", prompt: "Which of these filter or sort rows?", choices: [{ text: "WHERE", correct: true }, { text: "ORDER BY", correct: true }, { text: "CREATE", correct: false }] },
  { type: "true_false", prompt: "SELECT changes the data in a table.", correct: false, explanation: "SELECT reads; UPDATE changes." },
  { type: "fill_blank", prompt: "Complete the query: SELECT name ___ users;", acceptedAnswers: ["FROM"] },
  { type: "matching", prompt: "Match each keyword to what it does.", pairs: [{ left: "WHERE", right: "Keeps some rows" }, { left: "ORDER BY", right: "Sorts rows" }] },
  { type: "ordering", prompt: "Put the parts of a query in order.", items: ["SELECT", "FROM", "WHERE"] },
];

/** 20 exam questions (twice 10 per try), so the example imports with an exam pool big enough to publish. */
function exampleExam(section: number) {
  return Array.from({ length: 10 }, (_, index) => (index % 2 === 0
    ? { type: "true_false", prompt: `Section ${section}, statement ${index + 1}: SELECT reads rows.`, correct: true }
    : { type: "single", prompt: `Section ${section}, question ${index + 1}: which keyword filters rows?`, choices: [{ text: "WHERE", correct: true }, { text: "INSERT", correct: false }] }));
}

function exampleCourse() {
  return {
    format: COURSE_FORMAT,
    title: "Intro to SQL",
    summary: "Read and filter data with SELECT.",
    description: "A short example course: two readings, a video, a quiz with every question type and a final exam pool.",
    category: "Databases",
    cover: "images/cover.png",
    examQuestionsPerTry: 10,
    sections: [
      {
        title: "Getting started",
        lessons: [
          { type: "document", file: "lessons/01-what-is-sql.md" },
          { type: "video", title: "Your first query", video: "https://youtu.be/dQw4w9WgXcQ", minutes: 8 },
          { type: "quiz", title: "Check yourself", minutes: 5, questions: EXAMPLE_QUIZ },
        ],
        examQuestions: exampleExam(1),
      },
      {
        title: "Filtering rows",
        lessons: [{ type: "document", file: "lessons/02-where.md" }],
        examQuestions: exampleExam(2),
      },
    ],
  };
}

function exampleFiles(): Record<string, string | Uint8Array> {
  const folder = COURSE_FORMAT_FILES.example;
  return {
    [`${folder}/${COURSE_MANIFEST_NAME}`]: `${JSON.stringify(exampleCourse(), null, 2)}\n`,
    [`${folder}/lessons/01-what-is-sql.md`]: writeLessonFile({
      frontMatter: { title: "What is SQL?", description: "SQL reads and changes data kept in tables.", minutes: 6 },
      body: [
        "## Tables",
        "",
        "A database keeps data in **tables**: rows of the same shape, with named columns.",
        "",
        "![A table of users with an id and a name column](../images/users-table.png)",
        "",
        "::tip",
        "Read a table's columns before you write a query.",
        "::",
        "",
      ].join("\n"),
    }),
    [`${folder}/lessons/02-where.md`]: writeLessonFile({
      frontMatter: { title: "Keep some rows with WHERE", minutes: 7 },
      body: [
        "## Filter rows",
        "",
        "`WHERE` keeps the rows that match a condition.",
        "",
        "```sql",
        "SELECT id, name",
        "FROM users",
        "WHERE active = 1;",
        "```",
        "",
      ].join("\n"),
    }),
    [`${folder}/images/cover.png`]: EXAMPLE_PNG,
    [`${folder}/images/users-table.png`]: EXAMPLE_PNG,
  };
}

/** The course section of the lesson format's SKILL.md. */
export function courseSkillSection(options: { siteUrl: string; callsPerMinutePerIp: number }) {
  const { siteUrl, callsPerMinutePerIp } = options;
  const url = (path: string) => served(siteUrl, path);
  return `## Whole courses (${COURSE_FORMAT})

To write a whole course, make a course file: a .zip of one folder with \`${COURSE_MANIFEST_NAME}\`, \`lessons/\` and
\`images/\`. The author imports it on the Courses page (Import course); every import makes a new draft.

1. Read the course manifest: ${url(COURSE_FORMAT_FILES.manifest)} (layout, fields, limits, problem codes) and the
   JSON Schema: ${url(COURSE_FORMAT_FILES.schema)}. An example folder that passes the check:
   ${url(COURSE_FORMAT_FILES.example)}/${COURSE_MANIFEST_NAME} (with lessons/01-what-is-sql.md, lessons/02-where.md,
   images/cover.png and images/users-table.png).
2. Write \`${COURSE_MANIFEST_NAME}\` (sections in order; document, video and quiz lessons; exam questions per section)
   and one lesson file per document lesson. In a course file a lesson file needs \`minutes\`, and may show an image of
   the course file by a path relative to itself: \`![What it shows](../images/a.png)\`.
3. Zip the folder and check it, until \`ok\` is true:

   \`\`\`bash
   cd my-course && zip -r ../my-course.zip . && cd ..
   curl -sS -X POST ${siteUrl}${COURSE_FORMAT_CHECK_PATH} -H 'content-type: application/zip' --data-binary @my-course.zip
   \`\`\`

   Each problem has a \`message\` naming the file and the place (section, lesson and question by number and title).
   The check allows ${callsPerMinutePerIp} calls a minute: fix every problem of one answer first.
4. Give the .zip to the author to import, or import it yourself with the author's API key:
   ${url(COURSE_API_SKILL_FILE)}.

Limits: ${COURSE_FILE_LIMITS.sections} sections, ${COURSE_FILE_LIMITS.lessons} lessons, ${COURSE_FILE_LIMITS.questions.toLocaleString("en-US")} questions (${COURSE_FILE_LIMITS.questionsPerQuiz} per quiz), ${COURSE_FILE_LIMITS.images} images of up to ${COURSE_LIMIT_WORDS.image} (${COURSE_LIMIT_WORDS.imagePixels}), a 10 MB zip.

${PICTURE_ADVICE}

Course problem codes:

${COURSE_FILE_PROBLEM_CODES.map((code) => `- \`${code}\`: ${COURSE_PROBLEM_FIXES[code]}`).join("\n")}
`;
}

/** The course part of llms.txt. */
export function courseLlmsSection(options: { siteUrl: string; callsPerMinutePerIp: number }) {
  const { siteUrl, callsPerMinutePerIp } = options;
  const url = (path: string) => served(siteUrl, path);
  return `# Course file format (${COURSE_FORMAT})

> To have an AI make a course and save it as a draft, follow ${siteUrl}/ai.md: no API key, the author presses Allow.
>
> A whole course can be written as one .zip: ${COURSE_MANIFEST_NAME} (the outline, quizzes and exam questions) with ${LESSON_FORMAT} lesson files and images. Anyone can check a course file at ${siteUrl}${COURSE_FORMAT_CHECK_PATH} (no account, ${callsPerMinutePerIp} calls a minute); the author imports it as a new draft.

## Format

- [Course manifest](${url(COURSE_FORMAT_FILES.manifest)}): the layout, the fields, the limits, the problem codes and how to fix each
- [course.json JSON Schema](${url(COURSE_FORMAT_FILES.schema)})
- [Example course.json](${url(COURSE_FORMAT_FILES.example)}/${COURSE_MANIFEST_NAME}): passes the check with its lesson files and images

## Check a course file

- POST ${siteUrl}${COURSE_FORMAT_CHECK_PATH} with the .zip as the body (\`application/zip\`). The answer lists problems as \`{ code, file?, where?, element?, detail?, line?, message }\`; \`ok\` is true when there are none.
`;
}

export interface BuildCourseFormatFilesOptions {
  /** The production site address, without a trailing slash. */
  siteUrl: string;
  /** Calls a minute per IP that production's RATE_LIMIT_COURSE_FORMAT allows (wrangler.jsonc). */
  callsPerMinutePerIp: number;
  /** Calls a minute per IP that production's RATE_LIMIT_API allows (the course import API, M22). */
  apiCallsPerMinutePerIp: number;
}

/** Every public course format file, by path from the repository root: text, or bytes for the example's images. */
export function buildCourseFormatFiles(options: BuildCourseFormatFilesOptions): Record<string, string | Uint8Array> {
  const { siteUrl, callsPerMinutePerIp, apiCallsPerMinutePerIp } = options;
  const limits = { requestBytes: COURSE_FILE_LIMITS.packageBytes, callsPerMinutePerIp, maxProblems: COURSE_FILE_LIMITS.problems };
  return {
    [COURSE_FORMAT_FILES.manifest]: `${JSON.stringify(manifest({ siteUrl, limits }), null, 2)}\n`,
    [COURSE_FORMAT_FILES.schema]: `${JSON.stringify(courseJsonSchema(), null, 2)}\n`,
    ...exampleFiles(),
    // The agent skill for the course import API (M22, decision 0058).
    [COURSE_API_SKILL_FILE]: courseApiSkill({ siteUrl, checkCallsPerMinutePerIp: callsPerMinutePerIp, apiCallsPerMinutePerIp }),
  };
}
