import { setSignedIn } from "~/features/auth/composables/useSignedIn";
import { authClient } from "~/features/auth/utils/auth-client";
import { useAuthorLeaveGuard } from "~/utils/author-leave";

// The one sign out, for the avatar's menu and the Settings page. The view changes only when the server said yes: on a
// shared computer, a sign-out that only looks done leaves the account open.

export function useSignOut() {
  const toast = useToast();
  const leaveGuard = useAuthorLeaveGuard();
  // Shared, so a press in the menu and one on Settings can't run at the same time.
  const signingOut = useState("auth:signing-out", () => false);

  async function serverSignedOut() {
    try {
      const { error } = await authClient.signOut();
      return !error;
    } catch {
      return false;
    }
  }

  async function signOut() {
    if (signingOut.value) return;
    signingOut.value = true;
    try {
      // Author area: ask about unsaved edits while still signed in, so "Keep editing" keeps both.
      if (leaveGuard && !(await leaveGuard.confirmLeave())) return;
      if (!(await serverSignedOut())) {
        toast.add({
          title: "Couldn't sign out",
          description: "You're still signed in. Check your connection and try again.",
          color: "error",
        });
        return;
      }
      setSignedIn(false);
      // Sign out first, then leave: going home can load a new document (ads), and nothing after that would run.
      leaveGuard?.discard();
      await navigateTo("/");
    } finally {
      signingOut.value = false;
    }
  }

  return { signOut, signingOut: readonly(signingOut) };
}
