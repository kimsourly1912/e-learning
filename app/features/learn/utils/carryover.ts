import { CARRYOVER_MAX_LESSONS } from "#shared/contracts/progress";
import { rpcErrorCode, useRpc } from "~/utils/rpc";
import { forgetWatchedVideos, readWatchedVideos } from "./visitor-memory";

// After a sign-up or a sign-in, the videos watched as a visitor carry over to the account as done, with no points
// (owner's decision, Dec 11). The server decides which of them count; the browser list is cleared once it has
// answered, so it is sent only once.

let sending: Promise<number> | null = null;

/**
 * Sends the browser's watched list, if any, and clears it. Returns how many lessons the server marked done. Only
 * call it for a signed-in learner. A network error keeps the list for the next page. The layout and a lesson page may
 * both ask at once: they share the one send, so the page reads its state after it.
 */
export function carryOverWatchedVideos() {
  sending ??= sendWatchedVideos().finally(() => {
    sending = null;
  });
  return sending;
}

async function sendWatchedVideos() {
  const lessonIds = Object.keys(readWatchedVideos());
  if (lessonIds.length === 0) return 0;
  const rpc = useRpc();
  let carriedOver = 0;
  for (let start = 0; start < lessonIds.length; start += CARRYOVER_MAX_LESSONS) {
    const piece = lessonIds.slice(start, start + CARRYOVER_MAX_LESSONS);
    try {
      carriedOver += (await rpc.progress.carryover({ lessonIds: piece })).carriedOver;
    } catch (error) {
      // A list the server refuses outright (a damaged entry) would be refused forever: drop it. Anything else
      // (offline, signed out meanwhile) keeps it for later.
      if (rpcErrorCode(error) !== "VALIDATION_FAILED") return carriedOver;
    }
    forgetWatchedVideos(piece);
  }
  return carriedOver;
}
