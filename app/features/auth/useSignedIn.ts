import { authClient } from "./auth-client";

// Whether someone is signed in, for display only: it changes what is shown (locks, sign-up links), never what is
// allowed; the server checks every request. Public pages are server-rendered and cached for everyone, so they render
// as a visitor sees them. To keep the account links from jumping on load (decision 0043), the browser keeps a hint of
// the last answer (SIGNED_IN_HINT_KEY in localStorage). An inline script in the head (nuxt.config.ts) reads it before
// the page paints and puts the `signed-in` class on <html>; until the page is running, both views are in the HTML and
// main.css shows the one the hint names. After that the state takes the hint, and the server's answer corrects both.

export const SIGNED_IN_HINT_KEY = "auth:signed-in";
export const SIGNED_IN_CLASS = "signed-in";
/** The same kind of hint for "is this the author's account?", from the signed-in summary: the header's link. */
export const AUTHOR_HINT_KEY = "auth:author";
export const AUTHOR_CLASS = "is-author";

export function useSignedIn() {
  return useState("auth:signed-in", () => false);
}

/** False while server-rendered HTML hydrates: then both views render and main.css picks one by the <html> class. */
export function useSignedInKnown() {
  return useState("auth:signed-in-known", () => false);
}

/** What to render: both views while not known yet (with the classes that let CSS pick), afterwards only one. */
export function useAccountView() {
  const signedIn = useSignedIn();
  const known = useSignedInKnown();
  return {
    showMember: computed(() => !known.value || signedIn.value),
    showVisitor: computed(() => !known.value || !signedIn.value),
    memberClass: computed(() => (known.value ? undefined : "signed-in-only")),
    visitorClass: computed(() => (known.value ? undefined : "visitor-only")),
  };
}

export function readSignedInHint() {
  try {
    return localStorage.getItem(SIGNED_IN_HINT_KEY) === "1";
  } catch {
    return false;
  }
}

/** Keeps the hint and the <html> class in step with the state (the auth-hint plugin calls it on every change). */
export function writeSignedInHint(signedIn: boolean) {
  document.documentElement.classList.toggle(SIGNED_IN_CLASS, signedIn);
  try {
    if (signedIn) localStorage.setItem(SIGNED_IN_HINT_KEY, "1");
    else localStorage.removeItem(SIGNED_IN_HINT_KEY);
  } catch {
    // Storage blocked: the class still follows the state for this page.
  }
  if (!signedIn) writeAuthorHint(false);
}

/** Whether the last summary said the account is the author's (the <html> class the head script set from the hint). */
export function readAuthorHint() {
  return import.meta.client && document.documentElement.classList.contains(AUTHOR_CLASS);
}

/** Keeps the author hint and the <html> class in step with the signed-in summary's answer. */
export function writeAuthorHint(isAuthor: boolean) {
  document.documentElement.classList.toggle(AUTHOR_CLASS, isAuthor);
  try {
    if (isAuthor) localStorage.setItem(AUTHOR_HINT_KEY, "1");
    else localStorage.removeItem(AUTHOR_HINT_KEY);
  } catch {
    // Storage blocked: the class still follows the answer for this page.
  }
}

/** Sets the state after a sign-in, sign-up or sign-out, so the next page renders the right view at once. */
export function setSignedIn(signedIn: boolean) {
  useSignedIn().value = signedIn;
  useSignedInKnown().value = true;
}

/** Who is signed in, asked from the server: null for a visitor, undefined when there was no answer. */
export async function fetchSessionUser() {
  try {
    const { data, error } = await authClient.getSession();
    return error ? undefined : (data?.user ?? null);
  } catch {
    return undefined;
  }
}

/** Takes the server's answer into the state and the hint. */
export function applySignedIn(signedIn: boolean) {
  setSignedIn(signedIn);
  // An unchanged state fires no watcher, but the hint may still be stale (a session that ended): write it anyway.
  if (import.meta.client) writeSignedInHint(signedIn);
}

/** Asks the server once (the layouts call it when they mount). A failed check leaves the visitor view. */
export async function refreshSignedIn() {
  applySignedIn(Boolean(await fetchSessionUser()));
}
