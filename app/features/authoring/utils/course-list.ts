import type { CourseSummaryView } from "#shared/contracts/course";

// The author's course list: one state per course, and the views over it.

export type CourseState = "published" | "draft" | "unpublished" | "takenDown" | "archived";
export type CourseListView = "all" | CourseState;

/** Taken down and archived win over the status underneath: that is what the author has to know. */
export function courseState(course: CourseSummaryView): CourseState {
  if (course.archived) return "archived";
  return course.takenDown ? "takenDown" : course.status;
}

const VIEWS: readonly { value: CourseListView; label: string }[] = [
  { value: "all", label: "All" },
  { value: "published", label: "Published" },
  { value: "draft", label: "Drafts" },
  { value: "unpublished", label: "Unpublished" },
  { value: "takenDown", label: "Taken down" },
  { value: "archived", label: "Archived" },
];

export function toCourseListView(value: unknown): CourseListView {
  return VIEWS.find((view) => view.value === value)?.value ?? "all";
}

/** "All" leaves out the archived ones: they were put away. */
export function coursesInView(options: { courses: readonly CourseSummaryView[]; view: CourseListView }) {
  const { courses, view } = options;
  return courses.filter((course) => (view === "all" ? !course.archived : courseState(course) === view));
}

/** The tabs with their counts. A state no course is in has no tab, except the open one. */
export function courseTabs(options: { courses: readonly CourseSummaryView[]; view: CourseListView }) {
  const { courses, view } = options;
  return VIEWS
    .map(({ value, label }) => ({ value, label, badge: coursesInView({ courses, view: value }).length }))
    .filter((tab) => tab.value === "all" || tab.value === view || tab.badge > 0);
}
