import type { EmailPayload } from "#server/features/outbox";

// The two account emails. Plain text first; the HTML version carries the same words and one link.
// The link is a one-time token: these payloads go to the outbox and are never logged.

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

export interface LinkEmailOptions {
  to: string;
  subject: string;
  intro: string;
  action: string;
  url: string;
  outro: string;
}

/** One paragraph, one link, one paragraph. Every value is escaped in the HTML. */
export function linkEmail(options: LinkEmailOptions): EmailPayload {
  const { to, subject, intro, action, url, outro } = options;
  const text = `${intro}\n\n${action}:\n${url}\n\n${outro}\n`;
  const html = [
    `<p>${escapeHtml(intro)}</p>`,
    `<p><a href="${escapeHtml(url)}">${escapeHtml(action)}</a></p>`,
    `<p>${escapeHtml(outro)}</p>`,
  ].join("\n");
  return { to, subject, text, html };
}

export function verifyEmailMessage(options: { to: string; url: string }): EmailPayload {
  const { to, url } = options;
  return linkEmail({
    to,
    url,
    subject: "Verify your email",
    intro: "Thanks for signing up. Verify your email to earn points, join the leaderboard and get certificates.",
    action: "Verify my email",
    outro: "If you didn't sign up, you can ignore this email.",
  });
}

export function resetPasswordMessage(options: { to: string; url: string }): EmailPayload {
  const { to, url } = options;
  return linkEmail({
    to,
    url,
    subject: "Reset your password",
    intro: "Someone asked to reset the password for your account. The link works for one hour.",
    action: "Choose a new password",
    outro: "If it wasn't you, ignore this email: your password stays the same.",
  });
}
