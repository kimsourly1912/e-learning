import { rpcErrorCode, rpcRequestId } from "~/utils/rpc";
import { authoringErrorMessage } from "./messages";

/**
 * Turns an author API error into a message, and sends a signed-out author to sign in. The server decides who is
 * the author; this only explains its answer.
 */
export function useAuthorErrors() {
  const route = useRoute();
  const toast = useToast();

  function messageFor(error: unknown) {
    const code = rpcErrorCode(error);
    let message = authoringErrorMessage(code);
    if (code === "UNKNOWN" || code === "INTERNAL") {
      const requestId = rpcRequestId(error);
      if (requestId) message += ` (reference ${requestId})`;
    }
    return message;
  }

  /** Shows the error as a toast; returns its code. A signed-out author is sent to sign in. */
  async function report(error: unknown) {
    const code = rpcErrorCode(error);
    if (code === "UNAUTHENTICATED") {
      await navigateTo({ path: "/sign-in", query: { returnTo: route.fullPath } });
      return code;
    }
    toast.add({ title: messageFor(error), color: "error" });
    return code;
  }

  return { messageFor, report };
}
