import { readSignedInHint, useSignedIn } from "~/features/auth";

// The browser's Back can bring a page back exactly as it was left (the back/forward cache), without running a guard: an
// admin page after its admin signed out, or the sign-in page with its button still busy after Google. Such a page is
// loaded again, so its guard runs. Pages for everyone, and an account page whose account is still signed in, stay.
export default defineNuxtPlugin(() => {
  const route = useRouter().currentRoute;
  const signedIn = useSignedIn();
  window.addEventListener("pageshow", (event) => {
    const { middleware } = route.value.meta;
    if (!event.persisted || !middleware) return;
    if (middleware !== "guest" && signedIn.value && readSignedInHint()) return;
    window.location.reload();
  });
});
