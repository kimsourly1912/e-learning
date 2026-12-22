import { linkEmail } from "#server/auth/emails";
import type { EmailPayload } from "#server/features/outbox";
import { cambodiaLongDate } from "#server/utils/time";
import { DOCS_PAGES } from "#shared/docs-pages/pages";

// The "your key ends soon" email (decision 0075). It names the date, never "in 7 days": after an outage or a retry that
// would be wrong. The key's name is text its author typed, so it stays out of the subject; linkEmail escapes it in the
// HTML. Never the key, its first letters or its hash.

export interface KeyEndsMessageOptions {
  to: string;
  /** The site's origin, no trailing slash. */
  siteOrigin: string;
  keyName: string;
  expiresAt: number;
}

export function keyEndsMessage(options: KeyEndsMessageOptions): EmailPayload {
  const { to, siteOrigin, keyName, expiresAt } = options;
  const date = cambodiaLongDate(expiresAt);
  return linkEmail({
    to,
    url: `${siteOrigin}/author/api-keys`,
    subject: `Your API key ends on ${date}`,
    intro: `Your API key “${keyName}” ends on ${date}, Cambodia time. Scripts and AI agents that use it stop working then.`,
    action: "Open your API keys",
    outro: "To keep them working, make a new key. Change it where your script or agent reads it, and run it once. "
      + `Then revoke the old key. The page ${siteOrigin}${DOCS_PAGES.automation.path} has the steps, under “Change the key in time”. `
      + "If you no longer need the key, do nothing.",
  });
}
