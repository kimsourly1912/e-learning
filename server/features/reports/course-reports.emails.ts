import { linkEmail } from "#server/auth/emails";
import type { EmailPayload } from "#server/features/outbox";

export interface CourseReportedEmailOptions {
  to: string;
  /** The site's origin, no trailing slash. */
  siteOrigin: string;
  courseTitle: string;
}

/** To an admin, for a course's first open report. It names the course only: the row outlives the reporter's account. */
export function courseReportedMessage(options: CourseReportedEmailOptions): EmailPayload {
  const { to, siteOrigin, courseTitle } = options;
  return linkEmail({
    to,
    url: `${siteOrigin}/admin/reports`,
    subject: "A course was reported",
    intro: `A learner reported the course "${courseTitle}".`,
    action: "Read the report",
    outro: "You get no more emails about this course until its reports are closed. You get this email because you are an admin.",
  });
}
