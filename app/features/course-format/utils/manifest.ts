import manifestJson from "~~/public/course-format/v1.json";
import exampleCourse from "~~/public/course-format/example/course.json?raw";

// The public course format page reads the same manifest the site serves at /course-format/v1.json (written by
// `pnpm format:build`, kept in step by a test), so the page and the file an agent downloads can't disagree. It is
// imported at build time: the page is server-rendered and needs no request for it.

export interface CourseFormatManifest {
  format: string;
  about: string;
  versioning: string;
  check: { limits: { requestBytes: number; callsPerMinutePerIp: number; maxProblems: number }; account: string };
  package: { layout: readonly string[]; wrapperFolder: string; refused: string; skipped: string; ignored: string; paths: string };
  courseJson: { rules: string; lessons: Record<"document" | "video" | "quiz", string>; questions: string };
  lessonFiles: { format: string; minutes: string; images: string; ignoredFields: string };
  limits: Record<"packageBytes" | "unpackedBytes" | "files" | "manifestBytes" | "sections" | "lessons" | "lessonFileBytes" | "imageBytes" | "imageSide" | "imagePixels" | "images" | "imageUses" | "questionsPerQuiz" | "questions", number>;
  problems: readonly { code: string; fix: string }[];
}

export const manifest: CourseFormatManifest = manifestJson;

/** The example's `course.json`: a whole course that passes the check and imports. */
export const example: string = exampleCourse;

/** The files an agent can download, in the order the page lists them. */
export const COURSE_FORMAT_DOWNLOADS = [
  { path: "/course-format/v1.json", label: "v1.json", note: "The manifest: the zip layout, the course.json rules, the limits and the problem codes." },
  { path: "/course-format/course.schema.json", label: "course.schema.json", note: "JSON Schema for course.json." },
  { path: "/course-format/example/course.json", label: "example/course.json", note: "The example course's outline: two sections, four lessons, a quiz and a final exam pool." },
  { path: "/lesson-format/SKILL.md", label: "SKILL.md", note: "Instructions an AI agent can load to write lesson files and course files." },
  { path: "/llms.txt", label: "llms.txt", note: "A short index of all of the above for AI agents." },
] as const;

/** The other files of the example folder, so a person can read a whole course file. */
export const EXAMPLE_FILES = [
  { path: "/course-format/example/lessons/01-what-is-sql.md", label: "lessons/01-what-is-sql.md" },
  { path: "/course-format/example/lessons/02-where.md", label: "lessons/02-where.md" },
  { path: "/course-format/example/images/cover.png", label: "images/cover.png" },
  { path: "/course-format/example/images/users-table.png", label: "images/users-table.png" },
] as const;

/** The limits as lines of words, in the order the page lists them. */
export function limitLines(limits: CourseFormatManifest["limits"]) {
  const mb = (bytes: number) => `${bytes / 1024 / 1024} MB`;
  const kb = (bytes: number) => `${bytes / 1024} KB`;
  return [
    `The .zip: ${mb(limits.packageBytes)}, and ${mb(limits.unpackedBytes)} once unpacked`,
    `${limits.files} files in all`,
    `course.json: ${kb(limits.manifestBytes)}`,
    `${limits.sections} sections and ${limits.lessons} lessons`,
    `A lesson file: ${kb(limits.lessonFileBytes)}`,
    `${limits.images} different images of ${mb(limits.imageBytes)} each, used at most ${limits.imageUses} times`,
    `An image: ${limits.imageSide.toLocaleString("en-US")} pixels on a side and ${limits.imagePixels / 1_000_000} million in all`,
    `${limits.questionsPerQuiz} questions in a quiz, ${limits.questions.toLocaleString("en-US")} in the whole course`,
  ];
}
