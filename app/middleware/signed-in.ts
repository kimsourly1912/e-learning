import { applySignedIn, fetchSessionUser, readSignedInHint, useSignedIn, useSignedInKnown } from "~/features/auth";

// For the pages that need an account (decision 0060): a visitor goes to sign in before the page shows, then comes back.
// Not the protection: the server checks every request. So a browser that thinks it is signed in goes straight in, with
// no extra call, and the page itself handles a session that has ended (UNAUTHENTICATED).
export default defineNuxtRouteMiddleware(async (to) => {
  if (import.meta.server) return;
  const thinksSignedIn = useSignedInKnown().value ? useSignedIn().value : readSignedInHint();
  if (thinksSignedIn) return;
  const user = await fetchSessionUser();
  // No answer (offline, server error): open the page, which shows its own error.
  if (user === undefined) return;
  applySignedIn(user !== null);
  // The browser may hold this page's CSP already, and the sign-in page needs its own (Turnstile).
  if (!user) return navigateTo({ path: "/sign-in", query: { returnTo: to.fullPath } }, { external: true, replace: true });
});
