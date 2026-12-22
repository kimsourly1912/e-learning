import { linkEmail } from "#server/auth/emails";
import type { EmailPayload } from "#server/features/outbox";

// The application emails (M27). The one to the admin names nobody: account deletion clears emails sent to the deleted
// address only, so another person's inbox row must hold nothing about the applicant.

interface ApplicationEmailOptions {
  to: string;
  /** The site's origin, no trailing slash. */
  siteOrigin: string;
}

export function applicationReceivedMessage(options: ApplicationEmailOptions): EmailPayload {
  const { to, siteOrigin } = options;
  return linkEmail({
    to,
    url: `${siteOrigin}/become-an-author`,
    subject: "We got your request to become an author",
    intro: "Thanks for asking to teach on our site. We'll read your request and email you when we decide.",
    action: "See or withdraw my request",
    outro: "If you didn't send this, sign in and withdraw it, then change your password.",
  });
}

export function newApplicationMessage(options: ApplicationEmailOptions): EmailPayload {
  const { to, siteOrigin } = options;
  return linkEmail({
    to,
    url: `${siteOrigin}/admin/applications`,
    subject: "New author request",
    intro: "Someone asked to become an author.",
    action: "Review the request",
    outro: "You get this email because you are an admin.",
  });
}

export function applicationApprovedMessage(options: ApplicationEmailOptions): EmailPayload {
  const { to, siteOrigin } = options;
  return linkEmail({
    to,
    url: `${siteOrigin}/author`,
    subject: "You are now an author",
    intro: "You can now make and publish your own courses.",
    action: "Open the author area",
    outro: "Learners see your public name on your courses. You can change it in the author area.",
  });
}

export function applicationRejectedMessage(options: ApplicationEmailOptions & { reason: string }): EmailPayload {
  const { to, siteOrigin, reason } = options;
  return linkEmail({
    to,
    url: `${siteOrigin}/become-an-author`,
    subject: "Your request to become an author",
    intro: `We can't accept your request now. The reason: ${reason}`,
    action: "See my request",
    outro: "You can apply again 30 days after this decision.",
  });
}
