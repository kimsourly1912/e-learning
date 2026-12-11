// Course test helpers: an author context and quick ways to build a course outline through the real services.
import { vi } from "vitest";
import type { Db } from "#server/utils/db";
import { createCourse } from "#server/features/courses/courses.service";
import type { AuthorContext } from "#server/features/courses/courses.types";
import { createLesson } from "#server/features/courses/lessons.service";
import { createSection } from "#server/features/courses/sections.service";

export const NOW = Date.parse("2026-12-11T00:00:00Z");

export function authorContext(db: Db) {
  const afterCommit = vi.fn<(outboxIds: string[]) => void>();
  const context: AuthorContext = { db, actorId: "author-1", requestId: "request-1", now: NOW, afterCommit };
  return { ...context, afterCommit };
}

export async function errorOf(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    return error as { code?: string; status?: number; message?: string; data?: Record<string, unknown> };
  }
  throw new Error("expected an error");
}

/** A draft course with one section holding a video lesson and a document lesson. */
export async function buildCourse(db: Db, slug = "intro-sql") {
  const context = authorContext(db);
  const course = await createCourse({ ...context, input: { title: "Intro to SQL", slug } });
  const withSection = await createSection({ ...context, input: { courseId: course.id, title: "Basics" } });
  const section = withSection.sections[0]!;
  const video = await createLesson({
    ...context,
    input: { type: "video", sectionId: section.id, title: "Welcome", durationSeconds: 300, video: { source: "youtube", ref: "dQw4w9WgXcQ" } },
  });
  const document = await createLesson({
    ...context,
    input: { type: "document", sectionId: section.id, title: "Reading", durationSeconds: 600 },
  });
  return { courseId: course.id, sectionId: section.id, videoId: video.id, documentId: document.id };
}

/** Bytes that start like a real PNG, JPEG or PDF file. */
export const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3]);
export const PDF_BYTES = new TextEncoder().encode("%PDF-1.7\n%test\n");

export function fileOf(bytes: Uint8Array, name: string, type: string) {
  return new File([new Uint8Array(bytes)], name, { type });
}
