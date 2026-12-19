// Matching a course file to a course's current content (M23, decision 0059). A course file has no ids, so replacing a
// course that has left draft keeps the ids of what it can recognise: sections by title, lessons by title and type
// (anywhere in the course, so a lesson moved to another section keeps its id and its learners' progress), quiz
// questions by prompt inside their matched lesson, and exam questions by prompt. Each in order: the first row of the
// course with that key, not yet taken, is matched to the first item of the file with it. Everything else gets a new id,
// and the course's unmatched rows are removed. A lesson renamed in the file is therefore removed and added. Pure.

export interface MatchableContent {
  /** In course order. */
  sections: { id: string; title: string }[];
  /** In course order (by section, then position). */
  lessons: { id: string; title: string; type: string }[];
  /** In position order inside their lesson or section. */
  questions: { id: string; pool: "lesson" | "exam"; lessonId: string | null; prompt: string }[];
}

export interface IdMatcher {
  section: (title: string) => string;
  lesson: (options: { title: string; type: string }) => string;
  /** `lessonId` is the matched (or new) id of the question's lesson. */
  quizQuestion: (options: { lessonId: string; prompt: string }) => string;
  examQuestion: (prompt: string) => string;
}

function queues<T>(items: T[], keyOf: (item: T) => string, idOf: (item: T) => string) {
  const byKey = new Map<string, string[]>();
  for (const item of items) {
    const key = keyOf(item);
    byKey.set(key, [...(byKey.get(key) ?? []), idOf(item)]);
  }
  return byKey;
}

/** The id for the next file item with this key: the course's next unmatched row with it, else a new id. */
function take(byKey: Map<string, string[]>, key: string, newId: () => string) {
  return byKey.get(key)?.shift() ?? newId();
}

const SEPARATOR = "\u0000";

/** Ids for a course file's items, matched to `content` (see the file comment). New ids come from `newId`. */
export function matchCourseIds(options: { content: MatchableContent; newId: () => string }): IdMatcher {
  const { content, newId } = options;
  const sections = queues(content.sections, (row) => row.title, (row) => row.id);
  const lessons = queues(content.lessons, (row) => `${row.type}${SEPARATOR}${row.title}`, (row) => row.id);
  const quiz = queues(
    content.questions.filter((row) => row.pool === "lesson"),
    (row) => `${row.lessonId ?? ""}${SEPARATOR}${row.prompt}`,
    (row) => row.id,
  );
  const exam = queues(content.questions.filter((row) => row.pool === "exam"), (row) => row.prompt, (row) => row.id);
  return {
    section: (title) => take(sections, title, newId),
    lesson: ({ title, type }) => take(lessons, `${type}${SEPARATOR}${title}`, newId),
    quizQuestion: ({ lessonId, prompt }) => take(quiz, `${lessonId}${SEPARATOR}${prompt}`, newId),
    examQuestion: (prompt) => take(exam, prompt, newId),
  };
}

/** Every id gets a new one: an import, and a draft replaced from a file. */
export function newIdsOnly(newId: () => string): IdMatcher {
  return { section: () => newId(), lesson: () => newId(), quizQuestion: () => newId(), examQuestion: () => newId() };
}
