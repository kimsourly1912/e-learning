import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// Correct answers never reach a learner before a submit (spec "Quizzes", security.md). The learner side reads
// questions through repository functions that select content_json only, so a missing mapper step can't leak
// answers (data-model.md "questions"). This test fails if any repository other than the allowed ones mentions the
// answer key column or selects whole question rows. Add a file here only if it is author-only, or grades on the server (M9 quizzes, M10 exam
// tries), and say why.

const ROOT = resolve(import.meta.dirname, "../..");
const FEATURES_DIR = join(ROOT, "server/features");

const ALLOWED: Record<string, string> = {
  "server/features/courses/questions.repository.ts": "author only: the question editor shows and saves the answers",
};

// Naming the column, or selecting whole question rows (`select()` with no columns selects the answer key too).
const ANSWER_KEY = /answerKeyJson|answer_key_json|\.select\(\s*\)\s*\.from\(\s*questions\b/;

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
    expect(mentionsAnswerKey("db.select({ content: questions.contentJson }).from(questions)")).toBe(false);
  });
});
