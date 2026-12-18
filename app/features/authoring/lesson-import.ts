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

/**
 * The values the form takes from the file. A `slug` line is never applied: the site makes the address (decision 0054),
 * so Save never sends one.
 */
export function importedFields(options: ImportOptions) {
  const { frontMatter, current } = options;
  return {
    title: frontMatter.title,
    description: frontMatter.description ?? current.description,
    durationSeconds:
      frontMatter.minutes === undefined
        ? current.durationSeconds
        : secondsFromMinutes({ minutes: frontMatter.minutes, currentSeconds: current.savedDurationSeconds }),
  };
}

export interface ImportVersionOptions {
  /** The file's `version`, if it has one. */
  fileVersion: number | undefined;
  /** The version the page was filled from. */
  loadedVersion: number;
}

/**
 * The version Save sends after an import (expectedVersion). The file's version guards its body. The fields the file
 * leaves out keep the page's values, so the page's version must guard them too: the lower of the two. A file from an
 * older version gets the 409; so does a file newer than the page, which would otherwise put the page's older
 * description or length back over the newer ones without a word.
 */
export function importVersion(options: ImportVersionOptions) {
  const { fileVersion, loadedVersion } = options;
  return fileVersion === undefined ? loadedVersion : Math.min(fileVersion, loadedVersion);
}

/** What the review says about the file's version, or null when it matches the page (or the file has none). */
export function versionNote(options: ImportVersionOptions) {
  const { fileVersion, loadedVersion } = options;
  if (fileVersion === undefined || fileVersion === loadedVersion) return null;
  if (fileVersion < loadedVersion) {
    return `This file was exported from version ${fileVersion}; the lesson is at version ${loadedVersion}. Save will be refused, so the newer changes aren't lost. To replace them with this file, remove the version line from the file and import it again.`;
  }
  return `This file was exported from version ${fileVersion}, newer than this page (version ${loadedVersion}). Save will be refused if the lesson changed since the page opened: reload the page, then import the file again.`;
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
    // The lesson always keeps its slug (an import never applies it). Part B removes this row.
    row({ label: "Slug", from: current.slug, to: current.slug, present: false }),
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
