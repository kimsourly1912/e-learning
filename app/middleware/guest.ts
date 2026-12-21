import { needsFullLoad } from "#shared/utils/ad-pages";
import { needsFullPageLoad } from "#shared/utils/player-pages";
import { applySignedIn, fetchSessionUser, guestPageRedirect } from "~/features/auth";

// For /sign-in, /sign-up, /reset-password and /verify-email (decision 0060): someone already signed in goes on to
// `returnTo` (or home). Asks the server, not the hint: a stale hint would send a signed-out learner back and forth.
export default defineNuxtRouteMiddleware(async (to) => {
  if (import.meta.server) return;
  const user = await fetchSessionUser();
  // No answer (offline, server error): open the page.
  if (user === undefined) return;
  applySignedIn(user !== null);
  const target = guestPageRedirect({ path: to.path, query: to.query, user });
  if (!target) return;
  // The browser may hold this page's CSP already, so a page with its own CSP must load fully. The ad-boundary plugin
  // skips the first navigation, which this redirect can be part of.
  const { adsenseClient } = useRuntimeConfig().public;
  const external = needsFullPageLoad(target) || needsFullLoad({ from: to.path, to: target, firstLoad: false, adsenseClient });
  return navigateTo(target, { external, replace: true });
});
