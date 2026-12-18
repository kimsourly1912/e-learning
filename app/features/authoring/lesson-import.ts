import { secondsFromMinutes } from "#shared/documents/lesson-file";
import type { LessonFrontMatter } from "#shared/documents/lesson-file";

// What Import .md does with a lesson file (M18, decision 0052), apart from the screen: which values the form takes
// and what the review lists. A field left out of the file keeps the lesson's value; `description: ""` clears it.

export interface ImportCurrent {
  title: string;
  slug: string;
  description: string;
  /** The length in the form now. */
  durationSeconds: number;
  /** The length the lesson has saved: Export wrote the minutes of it, so unchanged minutes keep its seconds. */
  savedDurationSeconds: number;
  /** The Markdown the page holds (as last saved, or typed in the Markdown box). */
  body: string;
}

export interface ImportOptions {
  frontMatter: LessonFrontMatter;
  body: string;
  current: ImportCurrent;
}

/** The values the form takes from the file. */
export function importedFields(options: ImportOptions) {
  const { frontMatter, current } = options;
  return {
    title: frontMatter.title,
    slug: frontMatter.slug ?? current.slug,
    description: frontMatter.description ?? current.description,
    durationSeconds:
      frontMatter.minutes === undefined
        ? current.durationSeconds
        : secondsFromMinutes({ minutes: frontMatter.minutes, currentSeconds: current.savedDurationSeconds }),
  };
}

export type ImportStatus = "changed" | "same" | "kept";

export interface ImportRow {
  label: string;
  status: ImportStatus;
  from: string;
  to: string;
}

function lineCount(text: string) {
  return text === "" ? 0 : text.replace(/\n$/, "").split("\n").length;
}

function minutesText(seconds: number) {
  return `${Math.ceil(seconds / 60)} min`;
}

function row(options: { label: string; from: string; to: string; present: boolean }): ImportRow {
  const { label, from, to, present } = options;
  if (!present) return { label, status: "kept", from, to: from };
  return { label, status: from === to ? "same" : "changed", from, to };
}

/** The review's rows: title, slug, description, length and text, each changed, the same, or kept (not in the file). */
export function describeImport(options: ImportOptions): ImportRow[] {
  const { frontMatter, body, current } = options;
  const next = importedFields(options);
  const text = (value: string) => (value === "" ? "(empty)" : value);
  return [
    row({ label: "Title", from: current.title, to: next.title, present: true }),
    row({ label: "Slug", from: current.slug, to: next.slug, present: frontMatter.slug !== undefined }),
    row({ label: "Description", from: text(current.description), to: text(next.description), present: frontMatter.description !== undefined }),
    row({ label: "Length", from: minutesText(current.durationSeconds), to: minutesText(next.durationSeconds), present: frontMatter.minutes !== undefined }),
    {
      label: "Text",
      status: current.body === body ? "same" : "changed",
      from: `${lineCount(current.body)} lines`,
      to: current.body === body ? `${lineCount(body)} lines` : `${lineCount(body)} lines, replaces the current text`,
    },
  ];
}
