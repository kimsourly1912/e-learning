import { authClient } from "./auth-client";

// Whether someone is signed in, for public pages only: it changes what is shown (locks, sign-up links), never
// what is allowed; the server checks every request. Public pages are server-rendered and cached for everyone, so
// they always render as a visitor sees them and this turns true only after the page is running in the browser.

export function useSignedIn() {
  return useState("auth:signed-in", () => false);
}

/** Asks the server once (the public layout calls it when it mounts). A failed check leaves the visitor view. */
export async function refreshSignedIn() {
  const signedIn = useSignedIn();
  try {
    const { data } = await authClient.getSession();
    signedIn.value = Boolean(data?.user);
  } catch {
    signedIn.value = false;
  }
}
