import type * as v from "valibot";
import { useAuthorLeaveGuard } from "~/utils/author-leave";
import { rpcErrorCode, rpcRequestId } from "~/utils/rpc";
import { authoringErrorMessage, uploadProblem } from "~/features/authoring/utils/messages";

/**
 * Turns an author API error into a message, and sends a signed-out author to sign in. The server decides who is
 * the author; this only explains its answer.
 */
export function useAuthorErrors() {
  const route = useRoute();
  const toast = useToast();
  const leaveGuard = useAuthorLeaveGuard();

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
      const signIn = async () => navigateTo({ path: "/sign-in", query: { returnTo: route.fullPath } });
      await (leaveGuard ? leaveGuard.withoutPrompt(signIn) : signIn());
      return code;
    }
    toast.add({ title: messageFor(error), color: "error" });
    return code;
  }

  interface CheckUploadOptions {
    schema: v.GenericSchema<File>;
    file: File;
  }

  /** Checks a picked file before it is sent; shows why it can't be uploaded and returns false. */
  function checkUpload(options: CheckUploadOptions) {
    const { schema, file } = options;
    const problem = uploadProblem({ schema, file });
    if (problem) toast.add({ title: problem, color: "error" });
    return !problem;
  }

  return { checkUpload, messageFor, report };
}
