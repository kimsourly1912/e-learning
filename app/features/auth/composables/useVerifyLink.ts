import type { useTurnstile } from "./useTurnstile";
import { authClient } from "~/features/auth/utils/auth-client";
import { verifyEmailCallback } from "~/features/auth/utils/guest-pages";
import { authErrorMessage } from "~/features/auth/utils/messages";

// "Send a new link", on the sign-up, sign-in and verify pages (decision 0091). The server answers the same whether or not
// the address has an account waiting, so `sent` says nothing about it.

export interface UseVerifyLinkOptions {
  /** The page's Turnstile widget: sending mail needs a token (server: CAPTCHA_ENDPOINTS). */
  turnstile: Pick<ReturnType<typeof useTurnstile>, "token" | "reset">;
  /** Where the link brings the learner back to. */
  returnTo: () => string;
}

export function useVerifyLink(options: UseVerifyLinkOptions) {
  const { turnstile, returnTo } = options;
  const sending = ref(false);
  const sent = ref(false);
  const sendError = ref<string | null>(null);

  async function sendLink(email: string) {
    if (!turnstile.token.value) {
      sendError.value = "Please complete the check above.";
      return;
    }
    sending.value = true;
    sendError.value = null;
    const result = await authClient.sendVerificationEmail({
      email,
      callbackURL: verifyEmailCallback(returnTo()),
      fetchOptions: { headers: { "x-captcha-response": turnstile.token.value } },
    });
    sending.value = false;
    turnstile.reset();
    if (result.error) sendError.value = authErrorMessage(result.error);
    else sent.value = true;
  }

  function resetLink() {
    sent.value = false;
    sendError.value = null;
  }

  return { sendLink, resetLink, sending, sent, sendError };
}
