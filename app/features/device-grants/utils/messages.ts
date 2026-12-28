import type { CourseView } from "#shared/contracts/course";

// The words of the Allow page (M26, decision 0066). The server decides what happens; these only explain its answers.

export const CODE_GONE_MESSAGE = "This code is wrong, expired or already used. If you just pressed Allow, go back to your AI. If not, ask it for a new code.";
export const COURSE_CHANGED_MESSAGE = "This course changed. Check it, then press Allow again.";
export const COURSE_GONE_MESSAGE = "That course is gone or archived. Choose again.";

/** The limiter's answers and anything unexpected. */
export function failureMessage(code: string) {
  if (code === "RATE_LIMITED" || code === "UNAVAILABLE") return "Wait a minute and try again.";
  return "Something went wrong. Try again.";
}

/** What saving into this course overwrites. */
export function lossText(course: Pick<CourseView, "status" | "update">) {
  if (course.status === "draft") return "Everything in this draft will be replaced. You can't undo this.";
  if (course.update) return "Your unpublished changes in this course's private update will be replaced. You can't undo this. Learners see nothing until you publish.";
  return "The course goes into a new private update. Learners see nothing until you publish it.";
}
