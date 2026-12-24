import { useSignedIn } from "~/features/auth";
import { clearKeptQuizzes } from "~/features/learn";

// Answers kept in memory belong to the account that typed them: a sign-out or an ended session drops them, whichever
// page is open. `sync`, so a sign-in straight after still finds them gone.
export default defineNuxtPlugin(() => {
  watch(useSignedIn(), (signedIn) => {
    if (!signedIn) clearKeptQuizzes();
  }, { flush: "sync" });
});
