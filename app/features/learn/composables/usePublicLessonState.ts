import type { LessonStateView } from "#shared/contracts/progress";
import { setSignedIn, useSignedIn, useSignedInCheck, useSignedInKnown } from "~/features/auth";
import { carryOverWatchedVideos } from "~/features/learn/utils/carryover";
import { takeClosingBeat } from "~/features/learn/utils/closing-beat";
import { rpcErrorCode, useRpc } from "~/utils/rpc";

// The signed-in caller's state of a public lesson page (M16): done or not, the video position, PDF allowed, the
// outline's ticks. The page is the same cached HTML for everyone (decision 0023), so this is asked from the browser after the page loads,
// and only once the account check says someone is signed in, or got no answer: learn.lessonState reads the same session,
// so its answer settles who is here. It changes what is shown, never what is allowed: the
// server checks the session again on Mark as complete, the PDF, the heartbeat and the quiz.

export type PublicLessonStateStatus = "idle" | "loading" | "ready" | "failed";

export interface PublicLessonStateOptions {
  courseId: () => string;
  lessonId: () => string;
  /** Videos watched before signing in now count as done: how many. */
  onCarriedOver: (count: number) => void;
}

export function usePublicLessonState(options: PublicLessonStateOptions) {
  const { courseId, lessonId, onCarriedOver } = options;
  const rpc = useRpc();
  const signedIn = useSignedIn();
  const known = useSignedInKnown();
  const check = useSignedInCheck();
  const state = ref<LessonStateView | null>(null);
  const status = ref<PublicLessonStateStatus>("idle");
  /** Counts the calls: an answer to an older one (another lesson, a sign-out) is dropped. */
  let latest = 0;

  /** Asks again keep what is shown: a failed refresh never takes a playing video or a quiz away. */
  async function load() {
    const call = ++latest;
    if (!state.value) status.value = "loading";
    try {
      // Videos watched as a visitor go first, so the ticks in the answer include them.
      const carried = await carryOverWatchedVideos();
      if (carried > 0) onCarriedOver(carried);
      if (call !== latest) return;
      const answer = await rpc.learn.lessonState({ courseId: courseId(), lessonId: lessonId() });
      if (call !== latest) return;
      state.value = answer;
      status.value = "ready";
      // Only a session gets an answer: a check that fails later changes nothing.
      setSignedIn(true);
    } catch (error) {
      if (call !== latest) return;
      if (rpcErrorCode(error) === "UNAUTHENTICATED") {
        // The session ended: show the visitor view.
        state.value = null;
        status.value = "idle";
        setSignedIn(false);
        return;
      }
      if (!state.value) status.value = "failed";
    }
  }

  function clear() {
    latest += 1;
    state.value = null;
    status.value = "idle";
  }

  let gone = false;
  onBeforeUnmount(() => {
    gone = true;
  });

  onMounted(() => {
    // The video just left: if its last beat completed it, the state asked here may have been read before it.
    void takeClosingBeat()?.then((completed) => {
      if (completed && !gone && signedIn.value) void load();
    });
    watch(
      [() => (known.value && signedIn.value) || check.value === "failed", courseId, lessonId],
      ([ask]) => {
        if (ask) void load();
        else clear();
      },
      { immediate: true },
    );
  });

  return { state, status, reload: load };
}
