import type { LocationQuery } from "vue-router";
import { safeReturnPath } from "#shared/utils/return-path";
import { landingPath } from "./areas";
import type { AreaAccount } from "./areas";

// Which signed-in people the pages for visitors still let in (decision 0060). Everyone else is sent on by the `guest`
// route middleware. Display only: the server checks every request.

/** /sign-in and /reset-password open for a signed-in user who must sign in again (REAUTH_REQUIRED). */
export const REAUTH_QUERY = { reauth: "1" } as const;

/** Where the verification email's link lands: `verified` marks it, so the page can say that it worked. */
export function verifyEmailCallback(returnTo: string) {
  return `/verify-email?verified=1&returnTo=${encodeURIComponent(returnTo)}`;
}

export interface GuestPageVisit {
  /** The page's path ("/sign-in"). */
  path: string;
  query: LocationQuery;
  /** Who is signed in, as the server answered; null for a visitor. */
  user: ({ emailVerified: boolean } & AreaAccount) | null;
}

/** The path to send this visit to, or null to open the page. */
export function guestPageRedirect(options: GuestPageVisit): string | null {
  const { query, user } = options;
  const path = options.path.toLowerCase().replace(/\/+$/, "");
  const home = user ? landingPath({ returnTo: query.returnTo, user }) : safeReturnPath(query.returnTo);

  if (path === "/verify-email") {
    // The email link's answer, good or bad. It can open in a browser that isn't signed in.
    if (query.verified || query.error) return null;
    if (!user) return `/sign-in?returnTo=${encodeURIComponent(`/verify-email?returnTo=${encodeURIComponent(home)}`)}`;
    return user.emailVerified ? home : null;
  }

  if (!user) return null;
  if (path === "/sign-in" && query.reauth) return null;
  // The emailed reset link works whoever is signed in here.
  if (path === "/reset-password" && (query.reauth || query.token || query.error)) return null;
  return home;
}
