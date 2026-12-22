import { secondsFromMinutes } from "#shared/documents/lesson-file";
import type { LessonFrontMatter } from "#shared/documents/lesson-file";

// What Import .md does with a lesson file (M18, decision 0052), apart from the screen: which values the form takes
// and what the review lists. A field left out of the file keeps the lesson's value; `description: ""` clears it.

export interface ImportCurrent {
  title: string;
  description: string;
  /** The length in the form now. */
  durationSeconds: number;
  /** The length the lesson has saved: Export wrote the minutes of it, so unchanged minutes keep its seconds. */
  savedDurationSeconds: number;
  /** The Markdown the page holds (as last saved, or as a loaded file has it). */
  body: string;
}

/** A lesson file the author confirmed in the review (LessonFileTools). */
export interface LoadedLessonFile {
  frontMatter: LessonFrontMatter;
  body: string;
  /** An older file the author chose to put over the lesson. */
  replaceAnyway: boolean;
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
  /** The author pressed Replace anyway for an older file: load it against the page's own version. */
  replaceAnyway?: boolean;
}

/**
 * The version Save sends after an import (expectedVersion). The file's version guards its body. The fields the file
 * leaves out keep the page's values, so the page's version must guard them too: the lower of the two. A file from an
 * older version gets the 409; so does a file newer than the page, which would otherwise put the page's older
 * description or length back over the newer ones without a word.
 *
 * Replace anyway (an older file the author chose to put over the lesson) uses the page's own version, never the file's:
 * Save still gets 409 if the lesson changed after the page opened.
 */
export function importVersion(options: ImportVersionOptions) {
  const { fileVersion, loadedVersion, replaceAnyway = false } = options;
  if (replaceAnyway || fileVersion === undefined) return loadedVersion;
  return Math.min(fileVersion, loadedVersion);
}

/** The file was written from an older version of the lesson than the page holds. */
export function isOlderFile(options: ImportVersionOptions) {
  const { fileVersion, loadedVersion } = options;
  return fileVersion !== undefined && fileVersion < loadedVersion;
}

/** What the review says about the file's version, or null when it matches the page (or the file has none). */
export function versionNote(options: ImportVersionOptions) {
  const { fileVersion, loadedVersion } = options;
  if (fileVersion === undefined || fileVersion === loadedVersion) return null;
  if (fileVersion < loadedVersion) {
    return "This file is older than the lesson: the lesson was changed after the file was written. To put this file over the lesson as it is on this page, press Replace anyway, or Cancel to keep the lesson.";
  }
  return "This file is newer than this page. If the lesson changed after you opened the page, Save will be refused: reload the page, then import the file again.";
}

/** The file has a slug line. It is never applied: the site makes the address (decision 0054). */
export const IGNORED_SLUG_NOTE = "The slug line is ignored: the site makes the address.";

export function hasSlugLine(frontMatter: LessonFrontMatter) {
  return frontMatter.slug !== undefined;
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

/** The review's rows: title, description, length and text, each changed, the same, or kept (not in the file). */
export function describeImport(options: ImportOptions): ImportRow[] {
  const { frontMatter, body, current } = options;
  const next = importedFields(options);
  const text = (value: string) => (value === "" ? "(empty)" : value);
  return [
    row({ label: "Title", from: current.title, to: next.title, present: true }),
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
