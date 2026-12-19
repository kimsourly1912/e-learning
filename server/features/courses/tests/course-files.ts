// Course file test helpers (M19): zip a folder held in memory, and a small valid course to start from.
import { zipSync } from "fflate";
import type { Zippable } from "fflate";
import { PNG_BYTES } from "./fixtures";

export type FolderFiles = Record<string, string | Uint8Array>;

/** Zips files given by path (a fixed time, so the same files give the same bytes). */
export function zipOf(files: FolderFiles) {
  const tree: Zippable = {};
  for (const [path, content] of Object.entries(files)) {
    tree[path] = [typeof content === "string" ? new TextEncoder().encode(content) : content, { mtime: new Date("2026-12-19T00:00:00Z") }];
  }
  return zipSync(tree);
}

export function lessonFile(options: { title: string; minutes?: number; body: string; description?: string }) {
  const { title, minutes = 5, body, description } = options;
  const lines = ["---", "format: lesson/v1", `title: ${JSON.stringify(title)}`];
  if (description) lines.push(`description: ${JSON.stringify(description)}`);
  if (minutes) lines.push(`minutes: ${minutes}`);
  lines.push("---", "", body);
  return lines.join("\n");
}

export const SAMPLE_MANIFEST = {
  format: "course/v1",
  title: "Intro to SQL",
  summary: "Read and filter data with SELECT.",
  description: "A short course for beginners.",
  category: "databases",
  cover: "images/cover.png",
  examQuestionsPerTry: 10,
  sections: [
    {
      title: "Getting started",
      lessons: [
        { type: "document", file: "lessons/01-what-is-sql.md" },
        { type: "video", title: "Your first query", video: "https://youtu.be/dQw4w9WgXcQ", minutes: 8 },
        {
          type: "quiz",
          title: "Check yourself",
          minutes: 5,
          questions: [
            { type: "true_false", prompt: "SELECT changes data.", correct: false, explanation: "SELECT only reads." },
            { type: "single", prompt: "Which keyword reads rows?", choices: [{ text: "SELECT", correct: true }, { text: "DROP", correct: false }] },
          ],
        },
      ],
      examQuestions: [
        { type: "single", prompt: "Which keyword reads rows?", choices: [{ text: "SELECT", correct: true }, { text: "DROP", correct: false }] },
        { type: "ordering", prompt: "Order the clauses.", items: ["SELECT", "FROM", "WHERE"] },
      ],
    },
    {
      title: "Filtering",
      lessons: [{ type: "document", file: "lessons/02-where.md" }],
    },
  ],
};

/** A valid course file's files: two document lessons (one with an image), a video, a quiz and two exam questions. */
export function sampleFiles(manifest: unknown = SAMPLE_MANIFEST): FolderFiles {
  return {
    "course.json": JSON.stringify(manifest, null, 2),
    "lessons/01-what-is-sql.md": lessonFile({
      title: "What is SQL?",
      description: "SQL reads and changes data in tables.",
      body: "## Tables\n\nSQL works on tables.\n\n![A table of three rows](../images/table.png)\n",
    }),
    "lessons/02-where.md": lessonFile({ title: "WHERE", minutes: 7, body: "## Filter rows\n\nUse `WHERE` to keep some rows.\n" }),
    "images/cover.png": PNG_BYTES,
    "images/table.png": PNG_BYTES,
  };
}

export function sampleZip(manifest: unknown = SAMPLE_MANIFEST) {
  return zipOf(sampleFiles(manifest));
}
