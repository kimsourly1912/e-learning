import { linkEmail } from "#server/auth/emails";
import type { EmailPayload } from "#server/features/outbox";

// What the admin's actions on an account tell its owner (M28, decision 0068). Every one carries the reason.

export interface AccountActionEmailOptions {
  to: string;
  /** The site's origin, no trailing slash. */
  siteOrigin: string;
  reason: string;
}

export function accountSuspendedMessage(options: AccountActionEmailOptions): EmailPayload {
  const { to, siteOrigin, reason } = options;
  return linkEmail({
    to,
    url: `${siteOrigin}/terms`,
    subject: "Your account is suspended",
    intro: `We suspended your account, so you can't sign in. The reason: ${reason}`,
    action: "Read our terms",
    outro: "Your points and certificates are kept.",
  });
}

export function accountUnsuspendedMessage(options: AccountActionEmailOptions): EmailPayload {
  const { to, siteOrigin, reason } = options;
  return linkEmail({
    to,
    url: `${siteOrigin}/sign-in`,
    subject: "Your account is open again",
    intro: `Your account is no longer suspended. The reason: ${reason}`,
    action: "Sign in",
    outro: "Your points and certificates are as you left them.",
  });
}

export function authorRevokedMessage(options: AccountActionEmailOptions): EmailPayload {
  const { to, siteOrigin, reason } = options;
  return linkEmail({
    to,
    url: `${siteOrigin}/terms`,
    subject: "You are no longer an author",
    intro: `You can't make or edit courses any more. The reason: ${reason}`,
    action: "Read our terms",
    outro: "Your courses are kept but left the catalog. Learners who already started one can finish it. You can still learn here.",
  });
}

export function authorRestoredMessage(options: AccountActionEmailOptions): EmailPayload {
  const { to, siteOrigin, reason } = options;
  return linkEmail({
    to,
    url: `${siteOrigin}/author`,
    subject: "You are an author again",
    intro: `You can make and edit courses again, and your published courses are back in the catalog. The reason: ${reason}`,
    action: "Open the author area",
    outro: "A course that was taken down stays down until it is restored too.",
  });
}
