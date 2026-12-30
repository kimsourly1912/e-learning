import type { EmailPayload } from "#server/features/outbox";

// The three account emails. Plain text first; the HTML version carries the same words and links.
// A link can be a one-time token: these payloads go to the outbox and are never logged.

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

interface LinkEmailOptions {
  to: string;
  subject: string;
  intro: string;
  links: { action: string; url: string }[];
  outro: string;
}

/** One paragraph, the links, one paragraph. Every value is escaped in the HTML. */
function linkEmail(options: LinkEmailOptions): EmailPayload {
  const { to, subject, intro, links, outro } = options;
  const text = [intro, ...links.map(({ action, url }) => `${action}:\n${url}`), outro].join("\n\n") + "\n";
  const html = [
    `<p>${escapeHtml(intro)}</p>`,
    ...links.map(({ action, url }) => `<p><a href="${escapeHtml(url)}">${escapeHtml(action)}</a></p>`),
    `<p>${escapeHtml(outro)}</p>`,
  ].join("\n");
  return { to, subject, text, html };
}

export function choosePasswordMessage(options: { to: string; url: string }): EmailPayload {
  const { to, url } = options;
  return linkEmail({
    to,
    subject: "Choose your password",
    intro: "Thanks for signing up. Choose a password to finish creating your account. The link works for 24 hours.",
    links: [{ action: "Choose my password", url }],
    outro: "If you didn't sign up, don't choose a password. We'll delete the sign-up.",
  });
}

export function resetPasswordMessage(options: { to: string; url: string }): EmailPayload {
  const { to, url } = options;
  return linkEmail({
    to,
    subject: "Reset your password",
    intro: "Someone asked to reset the password for your account. The link works for one hour.",
    links: [{ action: "Choose a new password", url }],
    outro: "If it wasn't you, ignore this email: your password stays the same.",
  });
}

/** To the owner of an account when someone signs up with its address. Nothing changed, so it only shows the ways in. */
export function existingAccountMessage(options: { to: string; signInUrl: string; resetUrl: string }): EmailPayload {
  const { to, signInUrl, resetUrl } = options;
  return linkEmail({
    to,
    subject: "You already have an account",
    intro: "Someone tried to sign up with this email address, but it already has an account. Nothing was changed.",
    links: [
      { action: "Sign in", url: signInUrl },
      { action: "Reset your password", url: resetUrl },
    ],
    outro: "If you use Google, choose Continue with Google on the sign-in page. If it wasn't you, ignore this email.",
  });
}
