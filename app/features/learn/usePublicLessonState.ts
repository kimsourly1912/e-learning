import type { LessonStateView } from "#shared/contracts/progress";
import { setSignedIn, useSignedIn, useSignedInKnown } from "~/features/auth";
import { rpcErrorCode, useRpc } from "~/utils/rpc";

// The signed-in caller's state of a public document lesson (M16): done or not, PDF allowed, the outline's ticks. The
// page is the same cached HTML for everyone (decision 0023), so this is asked from the browser after the page loads,
// and only once the account check says someone is signed in. It changes what is shown, never what is allowed: the
// server checks the session again on Mark as complete and the PDF.

export type PublicLessonStateStatus = "idle" | "loading" | "ready" | "failed";

export interface PublicLessonStateOptions {
  courseSlug: () => string;
  lessonSlug: () => string;
}

export function usePublicLessonState(options: PublicLessonStateOptions) {
  const { courseSlug, lessonSlug } = options;
  const rpc = useRpc();
  const signedIn = useSignedIn();
  const known = useSignedInKnown();
  const state = ref<LessonStateView | null>(null);
  const status = ref<PublicLessonStateStatus>("idle");
  /** Counts the calls: an answer to an older one (another lesson, a sign-out) is dropped. */
  let latest = 0;

  async function load() {
    const call = ++latest;
    status.value = "loading";
    try {
      const answer = await rpc.learn.lessonState({ courseSlug: courseSlug(), lessonSlug: lessonSlug() });
      if (call !== latest) return;
      state.value = answer;
      status.value = "ready";
    } catch (error) {
      if (call !== latest) return;
      state.value = null;
      if (rpcErrorCode(error) === "UNAUTHENTICATED") {
        // The session ended: show the visitor view.
        status.value = "idle";
        setSignedIn(false);
        return;
      }
      status.value = "failed";
    }
  }

  function clear() {
    latest += 1;
    state.value = null;
    status.value = "idle";
  }

  onMounted(() => {
    watch(
      [() => known.value && signedIn.value, courseSlug, lessonSlug],
      ([isSignedIn]) => {
        if (isSignedIn) void load();
        else clear();
      },
      { immediate: true },
    );
  });

  return { state, status, reload: load };
}
