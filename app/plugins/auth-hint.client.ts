import { readSignedInHint, useSignedIn, useSignedInKnown, writeSignedInHint } from "~/features/auth";

// Takes the signed-in hint into the state once the page is running (decision 0043): at once on SPA pages, after
// hydration on server-rendered ones (the HTML was rendered as a visitor sees it, and must hydrate as such). Then keeps
// the hint and the <html> class following the state. A server answer that came first is left alone.

export default defineNuxtPlugin((nuxtApp) => {
  const signedIn = useSignedIn();
  const known = useSignedInKnown();

  function takeHint() {
    if (known.value) return;
    signedIn.value = readSignedInHint();
    known.value = true;
  }

  if (nuxtApp.isHydrating) nuxtApp.hook("app:suspense:resolve", takeHint);
  else takeHint();

  watch(signedIn, writeSignedInHint);
});
