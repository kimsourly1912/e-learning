import { createAuthClient } from "better-auth/vue";
import { NO_ANSWER } from "./messages";

// Better Auth's browser client. Same origin (/api/auth); the session lives in an HttpOnly cookie the page
// can't read. The server decides who is signed in; this only asks it.
export const authClient = createAuthClient({ fetchOptions: { customFetchImpl: fetchOrNoAnswer } });

/**
 * With no connection `fetch` throws, and a form waiting for the answer would stay busy for good. It becomes an error
 * answer like any other, which the forms already show (messages.ts).
 */
async function fetchOrNoAnswer(...request: Parameters<typeof fetch>) {
  try {
    return await fetch(...request);
  } catch (error) {
    if (request[1]?.signal?.aborted) throw error;
    return Response.json({ code: NO_ANSWER, message: "No answer from the server" }, { status: 503 });
  }
}
