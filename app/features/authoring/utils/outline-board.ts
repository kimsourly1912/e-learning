import type { CourseView } from "#shared/contracts/course";
import type { LessonType } from "#shared/courses";

// The reorder board's working copy of the outline: titles and ids only. Moves change it in place (drag and drop or
// the arrow keys); nothing reaches the server until the author saves the whole order at once (section.arrange).

export interface BoardLesson {
  id: string;
  title: string;
  type: LessonType;
}

export interface BoardSection {
  id: string;
  title: string;
  lessons: BoardLesson[];
}

/** A fresh working copy of the course's outline. */
export function boardFrom(course: CourseView): BoardSection[] {
  return course.sections.map((section) => ({
    id: section.id,
    title: section.title,
    lessons: section.lessons.map((lesson) => ({ id: lesson.id, title: lesson.title, type: lesson.type })),
  }));
}

/** The order as text: equal for two boards in the same order. */
export function boardOrder(board: readonly BoardSection[]) {
  return board.map((section) => `${section.id}:${section.lessons.map((lesson) => lesson.id).join(",")}`).join("|");
}

/** The input section.arrange takes. */
export function arrangeSections(board: readonly BoardSection[]) {
  return board.map((section) => ({ id: section.id, lessonIds: section.lessons.map((lesson) => lesson.id) }));
}

interface StepSectionOptions {
  board: BoardSection[];
  index: number;
  offset: -1 | 1;
}

/** Moves a section one place up (-1) or down (1). Returns its new index, or null at the end of the list. */
export function stepSection(options: StepSectionOptions) {
  const { board, index, offset } = options;
  const to = index + offset;
  const [section] = board.splice(index, 1);
  if (!section) return null;
  if (to < 0 || to > board.length) {
    board.splice(index, 0, section);
    return null;
  }
  board.splice(to, 0, section);
  return to;
}

interface StepLessonOptions {
  board: BoardSection[];
  sectionIndex: number;
  lessonIndex: number;
  offset: -1 | 1;
}

/**
 * Moves a lesson one place up (-1) or down (1). Past the top or bottom of its section it goes to the end of the
 * section above or the start of the section below. Returns where it went, or null at the very start or end.
 */
export function stepLesson(options: StepLessonOptions) {
  const { board, sectionIndex, lessonIndex, offset } = options;
  const from = board[sectionIndex];
  const lesson = from?.lessons[lessonIndex];
  if (!from || !lesson) return null;
  let target = sectionIndex;
  let at = lessonIndex + offset;
  if (at < 0 || at >= from.lessons.length) {
    target = sectionIndex + offset;
    const next = board[target];
    if (!next) return null;
    at = offset < 0 ? next.lessons.length : 0;
  }
  from.lessons.splice(lessonIndex, 1);
  board[target]!.lessons.splice(at, 0, lesson);
  return { sectionIndex: target, lessonIndex: at };
}
