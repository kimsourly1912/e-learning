import type { LocationQuery } from "vue-router";
import { safeReturnPath } from "#shared/utils/return-path";

// The two areas only some accounts can open (decision 0091). Display only: the server checks every request.

export type AccountArea = "admin" | "author";

/** What the session's answer says about the account. A missing or unknown value opens nothing. */
export interface AreaAccount {
  isAdmin?: unknown;
  authorStatus?: unknown;
}

export interface AreaCheck {
  area: AccountArea;
  user: AreaAccount;
}

export function canOpenArea(options: AreaCheck) {
  const { area, user } = options;
  return area === "admin" ? user.isAdmin === true : user.authorStatus === "active";
}

/** The area a path is in ("/admin/users?page=2"), or null. Without case, as the router matches. */
export function areaOf(path: string): AccountArea | null {
  const name = /^\/(admin|author)(?:[/?#]|$)/i.exec(path)?.[1]?.toLowerCase();
  return name === "admin" || name === "author" ? name : null;
}

export interface LandingOptions {
  returnTo: LocationQuery[string] | undefined;
  /** Undefined when the server gave no answer: the area's own guard then decides. */
  user: AreaAccount | undefined;
}

/**
 * Where an account goes after it signed in: `returnTo`, or home when that is in an area it can't open. The address can be
 * the previous account's (an admin signed out, then a learner signed in), who should not start on an error page.
 */
export function landingPath(options: LandingOptions) {
  const { returnTo, user } = options;
  const path = safeReturnPath(returnTo);
  const area = areaOf(path);
  return area && user && !canOpenArea({ area, user }) ? "/" : path;
}

/**
 * Where Google sends an account back to. The account isn't known yet, so an address in an area goes through the sign-in
 * page, whose guard sends the account on with `landingPath`.
 */
export function googleCallbackPath(returnTo: string) {
  return areaOf(returnTo) ? `/sign-in?returnTo=${encodeURIComponent(returnTo)}` : returnTo;
}
