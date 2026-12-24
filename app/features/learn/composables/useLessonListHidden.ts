// The learner hid the lesson list. Kept in memory only, so it stays hidden on the next lesson (the page is remounted on
// every move) and a full page load shows the list again. No cookie, no storage.

export function useLessonListHidden() {
  return useState("learn:lesson-list-hidden", () => false);
}
