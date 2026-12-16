import type { LessonType } from "#shared/courses";
import type { Db } from "#server/utils/db";
import { markdownImageKeys } from "./document.rules";
import { buildOutline } from "./catalog.rules";
import { listVisibleLessonsOfCourse } from "./catalog.repository";
import { fileUrl } from "./files.rules";
import {
  findPlayerCourseBySlug,
  findVisibleLessonContent,
  listPlayerCoursesByIds,
  listSectionTitlesByIds,
  listVisibleLessonIdsOfCourses,
  listVisiblePlayerLessonsByIds,
} from "./player.repository";
import type { PlayerCourseRow, VisiblePlayerLessonRow } from "./player.repository";

// The courses feature's side of the lesson player (plan M8), used by the progress feature through index.ts.
// Content only: who may open a course is decided there (it knows who started what). Statuses come back as they
// are, so a draft or unpublished course is never mistaken for a published one.

/** D1 takes at most 100 bound parameters per query; id lists are read in pieces below that. */
const IDS_PER_QUERY = 90;

function inPieces<T>(items: readonly T[]) {
  const pieces: T[][] = [];
  for (let start = 0; start < items.length; start += IDS_PER_QUERY) pieces.push(items.slice(start, start + IDS_PER_QUERY));
  return pieces;
}

export interface PlayerCourse {
  id: string;
  slug: string;
  title: string;
  status: PlayerCourseRow["status"];
  coverUrl: string | null;
  /** Questions in each final exam try (M10). */
  examQuestionsPerTry: number;
}

function toPlayerCourse(row: PlayerCourseRow): PlayerCourse {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    status: row.status,
    coverUrl: row.coverKey ? fileUrl(row.coverKey) : null,
    examQuestionsPerTry: row.examQuestionsPerTry,
  };
}

/** A course by slug in any status, or undefined. */
export async function findPlayerCourse(options: { db: Db; slug: string }): Promise<PlayerCourse | undefined> {
  const row = await findPlayerCourseBySlug(options);
  return row ? toPlayerCourse(row) : undefined;
}

/** Courses by id in any status (for My learning). */
export async function listPlayerCourses(options: { db: Db; ids: string[] }): Promise<PlayerCourse[]> {
  const { db, ids } = options;
  const pieces = await Promise.all(inPieces([...new Set(ids)]).map((piece) => listPlayerCoursesByIds({ db, ids: piece })));
  return pieces.flat().map(toPlayerCourse);
}

/** The course's visible lessons grouped into sections, in outline order. */
export async function getPlayerOutline(options: { db: Db; courseId: string }) {
  return buildOutline(await listVisibleLessonsOfCourse(options));
}

export type PlayerOutline = Awaited<ReturnType<typeof getPlayerOutline>>;

/** Visible lesson ids per course: the lessons each course's finish rule and percent done count. */
export interface VisibleLessonRef {
  id: string;
  slug: string;
  type: LessonType;
}

/** Visible lessons of each course in outline order, with what a link to them needs (lessonHref). */
export async function listVisibleLessons(options: { db: Db; courseIds: string[] }) {
  const { db, courseIds } = options;
  const pieces = await Promise.all(
    inPieces([...new Set(courseIds)]).map((piece) => listVisibleLessonIdsOfCourses({ db, courseIds: piece })),
  );
  const byCourse = new Map<string, VisibleLessonRef[]>();
  for (const row of pieces.flat()) {
    const list = byCourse.get(row.courseId) ?? [];
    list.push({ id: row.id, slug: row.slug, type: row.type });
    byCourse.set(row.courseId, list);
  }
  return byCourse;
}

export async function listVisibleLessonIds(options: { db: Db; courseIds: string[] }) {
  const byCourse = await listVisibleLessons(options);
  return new Map([...byCourse].map(([courseId, list]) => [courseId, list.map((lesson) => lesson.id)]));
}

export type PlayerLesson = VisiblePlayerLessonRow;

/** Visible lessons by id, with their course status. Lessons that aren't visible are left out. */
export async function findPlayerLessons(options: { db: Db; ids: string[] }): Promise<PlayerLesson[]> {
  const { db, ids } = options;
  const pieces = await Promise.all(inPieces([...new Set(ids)]).map((piece) => listVisiblePlayerLessonsByIds({ db, ids: piece })));
  return pieces.flat();
}

export type PlayerLessonContent =
  | { type: "video"; video: { source: "youtube" | "vimeo" | "stream"; ref: string } }
  | { type: "document"; document: PlayerDocument; hasPdf: boolean }
  | { type: "quiz" };

/** What the player needs to load a document's render tree (loadDocumentTree), only when it may be shown. */
export interface PlayerDocument {
  lessonId: string;
  version: number;
  markdown: string;
}

/** A visible lesson's content, or undefined. A document's tree is read only once access allows it (progress). */
export async function getPlayerLessonContent(options: { db: Db; courseId: string; lessonId: string }): Promise<PlayerLessonContent | undefined> {
  const row = await findVisibleLessonContent(options);
  if (!row) return undefined;
  if (row.type === "video" && row.videoSource && row.videoRef) return { type: "video", video: { source: row.videoSource, ref: row.videoRef } };
  if (row.type === "document" && row.documentBody !== null) {
    return { type: "document", document: { lessonId: row.id, version: row.version, markdown: row.documentBody }, hasPdf: row.pdfKey !== null };
  }
  return { type: "quiz" };
}

/** The R2 key of a visible document lesson's PDF, or null when it has none or isn't visible. */
export async function findPlayerLessonPdfKey(options: { db: Db; courseId: string; lessonId: string }) {
  const row = await findVisibleLessonContent(options);
  return row?.type === "document" ? row.pdfKey : null;
}

/** Whether a visible document lesson of this course shows this image key in its saved text. */
export async function playerLessonShowsImage(options: { db: Db; courseId: string; lessonId: string; key: string }) {
  const { key, ...rest } = options;
  const row = await findVisibleLessonContent(rest);
  if (row?.type !== "document" || row.documentBody === null) return false;
  return markdownImageKeys({ lessonId: row.id, markdown: row.documentBody }).includes(key);
}

/** Section titles by id, in outline order, removed sections too (exam section scores, M10). */
export async function listSectionTitles(options: { db: Db; ids: string[] }) {
  const { db, ids } = options;
  const pieces = await Promise.all(inPieces([...new Set(ids)]).map((piece) => listSectionTitlesByIds({ db, ids: piece })));
  return pieces.flat().sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id)).map(({ id, title }) => ({ id, title }));
}
