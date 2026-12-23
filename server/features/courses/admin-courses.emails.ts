import { linkEmail } from "#server/auth/emails";
import type { EmailPayload } from "#server/features/outbox";

// What a takedown tells the course's owner (M28, decision 0068).

export interface CourseActionEmailOptions {
  to: string;
  /** The site's origin, no trailing slash. */
  siteOrigin: string;
  course: { id: string; title: string };
  reason: string;
}

export function courseTakenDownMessage(options: CourseActionEmailOptions): EmailPayload {
  const { to, siteOrigin, course, reason } = options;
  return linkEmail({
    to,
    url: `${siteOrigin}/author/courses/${course.id}`,
    subject: "Your course was taken down",
    intro: `We took down your course "${course.title}", so learners can't open it. The reason: ${reason}`,
    action: "Open the course",
    outro: "You can still edit it, but you can't publish it until we restore it. Certificates learners already have stay valid.",
  });
}

export function courseRestoredMessage(options: CourseActionEmailOptions): EmailPayload {
  const { to, siteOrigin, course, reason } = options;
  return linkEmail({
    to,
    url: `${siteOrigin}/author/courses/${course.id}`,
    subject: "Your course is back",
    intro: `We restored your course "${course.title}". The reason: ${reason}`,
    action: "Open the course",
    outro: "It is published or unpublished as you left it, and you can publish it again.",
  });
}
