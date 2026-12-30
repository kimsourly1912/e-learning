import type { AreaAccount } from "~/features/auth/utils/areas";
import { authClient } from "~/features/auth/utils/auth-client";

// Whether someone is signed in, for display only: it changes what is shown (locks, sign-up links), never what is
// allowed; the server checks every request. Public pages are server-rendered and cached for everyone, so they render
// as a visitor sees them. To keep the account links from jumping on load (decision 0043), the browser keeps a hint of
// the last answer (SIGNED_IN_HINT_KEY in localStorage). An inline script in the head (nuxt.config.ts) reads it before
// the page paints and puts the `signed-in` class on <html>; until the page is running, both views are in the HTML and
// main.css shows the one the hint names. After that the state takes the hint, and the server's answer corrects both.

export const SIGNED_IN_HINT_KEY = "auth:signed-in";
export const SIGNED_IN_CLASS = "signed-in";
/**
 * The same kind of hint for the header links that wait for the signed-in summary (decision 0045): each has a key in
 * localStorage and a class on <html>. The head script in nuxt.config.ts repeats these names.
 */
export const ACCOUNT_HINTS = {
  isAuthor: { key: "auth:author", className: "is-author" },
  isAdmin: { key: "auth:admin", className: "is-admin" },
  canApply: { key: "auth:can-apply", className: "can-apply" },
} as const;

export type AccountHints = Record<keyof typeof ACCOUNT_HINTS, boolean>;

const NO_HINTS: AccountHints = { isAuthor: false, isAdmin: false, canApply: false };

export function useSignedIn() {
  return useState("auth:signed-in", () => false);
}

/** False while server-rendered HTML hydrates: then both views render and main.css picks one by the <html> class. */
export function useSignedInKnown() {
  return useState("auth:signed-in-known", () => false);
}

/**
 * Whether the server (or a sign-in) has said who is signed in: not yet (`waiting`), it has (`answered`), or the check
 * got no answer (`failed`: offline, a server error). `known` is true as soon as the hint is taken, and after a failed
 * check the visitor view shows, so work that must not guess (a video that would save nothing for a learner taken for a
 * visitor) asks this.
 */
export type SignedInCheck = "waiting" | "answered" | "failed";

export function useSignedInCheck() {
  return useState<SignedInCheck>("auth:signed-in-check", () => "waiting");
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
  if (!signedIn) writeAccountHints(NO_HINTS);
}

/** What the last summary said, as the head script put it on <html>. All false before any answer. */
export function readAccountHints(): AccountHints {
  if (!import.meta.client) return { ...NO_HINTS };
  const classes = document.documentElement.classList;
  return {
    isAuthor: classes.contains(ACCOUNT_HINTS.isAuthor.className),
    isAdmin: classes.contains(ACCOUNT_HINTS.isAdmin.className),
    canApply: classes.contains(ACCOUNT_HINTS.canApply.className),
  };
}

/** Keeps the account hints and the <html> classes in step with the signed-in summary's answer. */
export function writeAccountHints(hints: AccountHints) {
  for (const name of ["isAuthor", "isAdmin", "canApply"] as const) {
    const { key, className } = ACCOUNT_HINTS[name];
    document.documentElement.classList.toggle(className, hints[name]);
    try {
      if (hints[name]) localStorage.setItem(key, "1");
      else localStorage.removeItem(key);
    } catch {
      // Storage blocked: the class still follows the answer for this page.
    }
  }
}

/** Sets the state after a sign-in, sign-up or sign-out, so the next page renders the right view at once. */
export function setSignedIn(signedIn: boolean) {
  useSignedIn().value = signedIn;
  useSignedInKnown().value = true;
  useSignedInCheck().value = "answered";
}

/** Who is signed in, asked from the server: null for a visitor, undefined when there was no answer. */
export async function fetchSessionUser() {
  try {
    const { data, error } = await authClient.getSession();
    if (error) return undefined;
    // The server also sends its own user fields, which the client's types don't know (server/auth/auth.ts).
    return data ? data.user as typeof data.user & AreaAccount : null;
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

/**
 * Asks the server once (the layouts call it when they mount). With no answer, what something else already learned from
 * the server stays; else the visitor view shows, marked as a guess (`failed`).
 */
export async function refreshSignedIn() {
  const user = await fetchSessionUser();
  if (user !== undefined) {
    applySignedIn(user !== null);
    return;
  }
  const check = useSignedInCheck();
  if (check.value === "answered") return;
  applySignedIn(false);
  check.value = "failed";
}
