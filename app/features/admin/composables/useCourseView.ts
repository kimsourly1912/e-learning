// Cards or a list on the admin's Courses page. A taste, not a filter: it stays in this browser, out of the address, so
// Reset filters and a shared link leave it alone.

export type CourseView = "grid" | "list";

const KEY = "admin:course-view";

function readView(): CourseView {
  try {
    return localStorage.getItem(KEY) === "list" ? "list" : "grid";
  } catch {
    return "grid";
  }
}

/** The admin pages render in the browser only, so the choice is known before the first paint. */
export function useCourseView() {
  const view = ref<CourseView>(readView());
  function setView(value: CourseView) {
    view.value = value;
    try {
      localStorage.setItem(KEY, value);
    } catch {
      // Storage blocked: the choice holds until the page is left.
    }
  }
  return { view: readonly(view), setView };
}
