import type { RouteLocationNormalized } from "vue-router";
import { applySignedIn, fetchSessionUser } from "~/features/auth/composables/useSignedIn";
import { canOpenArea } from "~/features/auth/utils/areas";
import type { AccountArea } from "~/features/auth/utils/areas";

// The admin and author areas' guard (decision 0091): a visitor signs in first, and an account that can't open the area
// gets the error page, never the area with a message in it. Not the protection: the server checks every request.

/** Shows the "Access denied" error page (app/error.vue). */
export const accessDenied = () => createError({ status: 403, statusText: "Access denied", fatal: true });

export interface AreaGuardOptions {
  area: AccountArea;
  to: RouteLocationNormalized;
  from: RouteLocationNormalized;
}

export async function guardArea(options: AreaGuardOptions) {
  const { area, to, from } = options;
  if (import.meta.server) return;
  // Asks the server on the way in, not the hint, which can be the previous account's. Between two pages of the area it
  // doesn't ask again: the pages' own calls answer for a session or a role that ended there.
  const opened = useState<AccountArea | null>("auth:opened-area", () => null);
  if (opened.value === area && from.meta.middleware === area) return;
  opened.value = null;
  const user = await fetchSessionUser();
  // No answer (offline, server error): open the page, which shows its own error.
  if (user === undefined) return;
  applySignedIn(user !== null);
  if (!user) return navigateTo({ path: "/sign-in", query: { returnTo: to.fullPath } }, { replace: true });
  if (!canOpenArea({ area, user })) return abortNavigation(accessDenied());
  opened.value = area;
}
