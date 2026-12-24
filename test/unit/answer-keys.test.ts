import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { publicLessonPageViewSchema } from "#shared/contracts/lesson";

// Correct answers never reach a learner before a submit (spec "Quizzes", security.md). The learner side reads
// questions through repository functions that select content_json only, so a missing mapper step can't leak
// answers (data-model.md "questions"). This test fails if any repository other than the allowed ones mentions the
// answer key column or selects whole question rows. Add a file here only if it is author-only, or grades on the server (M9 quizzes, M10 exam
// tries), and say why.

const ROOT = resolve(import.meta.dirname, "../..");
const FEATURES_DIR = join(ROOT, "server/features");

const ALLOWED: Record<string, string> = {
  "server/features/courses/questions.repository.ts": "author only: the question editor shows and saves the answers",
  "server/features/courses/quiz-grading.repository.ts":
    "grades lesson quizzes on the server (M9): its only caller, gradeQuizAnswers, returns right or wrong, never a key",
  "server/features/courses/exam-pool.repository.ts":
    "copies the exam pool's keys into a new try (M10): its only caller, drawExamQuestions, hands the copies to the exams feature for storage",
  "server/features/courses/course-updates.repository.ts":
    "author only (M23): copies whole question rows into a course's private update and back to the live tables at publish, in SQL; it returns no question rows",
  "server/features/exams/exam-keys.repository.ts":
    "stores and reads a try's copied keys for grading on the server (M10): only right or wrong and section scores leave",
};

// Naming the column, or selecting whole question rows (`select()` with no columns, or `select *` in raw SQL,
// selects the answer key too).
const ANSWER_KEY = /answerKeyJson|answer_key_json|\.select\(\s*\)\s*\.from\(\s*questions\b|select\s+\*\s+from\s+["'`]?questions\b/i;

function listRepositoryFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".repository.ts"))
    .map((entry) => join(entry.parentPath, entry.name));
}

export function mentionsAnswerKey(source: string) {
  return ANSWER_KEY.test(source);
}

describe("answer keys stay out of learner-side repositories", () => {
  const files = listRepositoryFiles(FEATURES_DIR).map((file) => relative(ROOT, file).replaceAll("\\", "/"));

  it("the allowed files exist", () => {
    for (const file of Object.keys(ALLOWED)) expect(files).toContain(file);
  });

  it.each(files.filter((file) => !(file in ALLOWED)))("%s never selects answer_key_json", (file) => {
    expect(mentionsAnswerKey(readFileSync(join(ROOT, file), "utf8"))).toBe(false);
  });

  it("the check itself catches a selection of the answer key", () => {
    expect(mentionsAnswerKey("db.select({ key: questions.answerKeyJson }).from(questions)")).toBe(true);
    expect(mentionsAnswerKey("sql`select answer_key_json from questions`")).toBe(true);
    expect(mentionsAnswerKey("db\n  .select()\n  .from(questions)")).toBe(true);
    expect(mentionsAnswerKey("sql`SELECT * FROM questions WHERE id = ${id}`")).toBe(true);
    expect(mentionsAnswerKey("db.select({ content: questions.contentJson }).from(questions)")).toBe(false);
  });
});

// The repository check above can't see a learner-side service that reuses the author's functions. These return
// whole question rows or the decoded question with its correct answers, so only the files listed may import them;
// a learner feature (M9 quizzes, M10 exam tries) must read questions through its own content-only repository.
const SOURCE_DIRS = ["server", "app", "shared"].map((dir) => join(ROOT, dir));

const ANSWER_KEY_FUNCTIONS: Record<string, readonly string[]> = {
  // content-target.service.ts reads only the question's course id, to route an author edit (M23).
  findQuestion: ["server/features/courses/questions.service.ts", "server/features/courses/content-target.service.ts"],
  listLiveQuestionsOfLesson: ["server/features/courses/questions.service.ts"],
  listLiveExamPool: ["server/features/courses/questions.service.ts"],
  toQuestionView: ["server/features/courses/questions.service.ts"],
  // course-import.service.ts compares a course file's question with the stored one (author replace, M23).
  decodeQuestion: ["server/features/courses/courses.mappers.ts", "server/features/courses/course-import.service.ts"],
  // M23: whole rows of a course, for an author's replace (matching) and an update's review and publish.
  listLiveQuestionsOfCourse: ["server/features/courses/course-import.service.ts", "server/features/courses/course-updates.service.ts"],
  listQuizAnswerKeys: ["server/features/courses/quiz.service.ts"],
  parseAnswerKey: ["server/features/courses/quiz.service.ts", "server/features/courses/exam.service.ts"],
  // M10: the exam's draw returns copies with keys; only the exams service stores them, and only it reads them back.
  listExamPoolForDraw: ["server/features/courses/exam.service.ts"],
  drawExamQuestions: ["server/features/courses/index.ts", "server/features/exams/exams.service.ts"],
  insertTryQuestionsStatements: ["server/features/exams/exams.service.ts"],
  listTryAnswerKeys: ["server/features/exams/exams.service.ts"],
};

/**
 * Only the author's procedures may call the question service: every function in it returns the answers. The dev
 * seed writes the mock questions through it; only `nuxt dev` registers that task, so no build holds it.
 */
const QUESTION_SERVICE_IMPORTERS = ["server/features/courses/courses.procedures.ts", "server/dev/seed.ts"];

interface ImportLine {
  names: string[];
  from: string;
  typeOnly: boolean;
}

/**
 * The named imports of a file (`import { a, b as c } from "x"`, `import type { ... }`), and its re-exports
 * (`export { a } from "x"`), so the feature's public door can't pass an answer-key function on either.
 */
function namedImports(source: string): ImportLine[] {
  const found: ImportLine[] = [];
  for (const match of source.matchAll(/(?:import|export)\s+(type\s+)?\{([^}]*)\}\s*from\s*["']([^"']+)["']/g)) {
    const names = (match[2] ?? "")
      .split(",")
      .map((part) => part.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0]?.trim() ?? "")
      .filter((name) => name !== "");
    found.push({ names, from: match[3] ?? "", typeOnly: match[1] !== undefined });
  }
  return found;
}

function listSourceFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && /\.(ts|vue)$/.test(entry.name))
    .map((entry) => relative(ROOT, join(entry.parentPath, entry.name)).replaceAll("\\", "/"))
    .filter((file) => !file.includes("/tests/") && !file.includes("node_modules/") && !file.startsWith("app/.nuxt"));
}

describe("the public lesson page says nothing about a quiz's questions (decision 0083)", () => {
  // The RPC layer sends only the keys of the output schema, so this list is all a visitor can get for a quiz. A key
  // for its questions, choices, answers or their count doesn't belong here: signed-in users load those with quiz.get.
  it("lesson.getPublic has these keys and no others", () => {
    expect(Object.keys(publicLessonPageViewSchema.entries.lesson.entries)).toEqual(["id", "type", "title", "durationSeconds", "description", "hasPdf", "video", "document"]);
    expect(Object.keys(publicLessonPageViewSchema.entries)).toEqual(["course", "lesson", "canonicalPath", "sections", "lessonCount", "previous", "next"]);
  });
});

describe("functions that return answer keys are imported only by author code", () => {
  const files = SOURCE_DIRS.flatMap(listSourceFiles);

  it("the allowed importers exist", () => {
    for (const file of [...Object.values(ANSWER_KEY_FUNCTIONS).flat(), ...QUESTION_SERVICE_IMPORTERS]) expect(files).toContain(file);
  });

  it.each(files)("%s imports no answer-key function it isn't allowed to", (file) => {
    const problems: string[] = [];
    for (const line of namedImports(readFileSync(join(ROOT, file), "utf8"))) {
      if (line.typeOnly) continue;
      if (/questions\.service$/.test(line.from) && !QUESTION_SERVICE_IMPORTERS.includes(file)) problems.push(`imports ${line.from}`);
      for (const name of line.names) {
        if (!Object.hasOwn(ANSWER_KEY_FUNCTIONS, name)) continue;
        if (!ANSWER_KEY_FUNCTIONS[name]?.includes(file)) problems.push(`imports ${name}`);
      }
    }
    expect(problems).toEqual([]);
  });

  it("the import check reads multi-line, aliased, type-only imports and re-exports", () => {
    const source = 'import {\n  findQuestion as find,\n  countLiveExamPool,\n} from "./questions.repository";\nimport type { QuestionRow } from "./questions.repository";\nexport { toQuestionView } from "./courses.mappers";';
    expect(namedImports(source)).toEqual([
      { names: ["findQuestion", "countLiveExamPool"], from: "./questions.repository", typeOnly: false },
      { names: ["QuestionRow"], from: "./questions.repository", typeOnly: true },
      { names: ["toQuestionView"], from: "./courses.mappers", typeOnly: false },
    ]);
  });
});
