import { ME_SUMMARY_MAX_COURSES } from "#shared/contracts/me";
import type { MeCourseProgress, MeSummaryView } from "#shared/contracts/me";
import { useRpc } from "~/utils/rpc";

// The signed-in summary, asked once per page from the browser (decision 0041). Public pages are cached for everyone,
// so they render as a visitor sees them; this adds the learner's own numbers after the page is running. The header
// and the page both ask: their slugs are gathered in the same tick and sent as one call (in pieces of 50). Any
// failure leaves the signed-out look. Nothing here decides anything: the server did, and checks every request.

export type SignedInSummary = Extract<MeSummaryView, { signedIn: true }>;

interface MeState {
  /** idle: not asked yet; loading: a call is on its way; ready: answered (visitor or learner); failed: any error. */
  status: "idle" | "loading" | "ready" | "failed";
  summary: SignedInSummary | null;
  /** Progress by course slug, for the courses asked so far that the learner started. */
  courses: Record<string, MeCourseProgress>;
}

function useMeState() {
  return useState<MeState>("me:summary", () => ({ status: "idle", summary: null, courses: {} }));
}

let waiting: Set<string> | null = null;

/** Joins the slugs of everyone asking in this tick into one call. Browser only: a server render never asks. */
export async function requestMeSummary(options: { courseSlugs?: readonly string[] } = {}) {
  if (import.meta.server) return;
  const { courseSlugs = [] } = options;
  const state = useMeState();
  const rpc = useRpc();
  if (waiting) {
    for (const slug of courseSlugs) waiting.add(slug);
    return;
  }
  const slugs = new Set(courseSlugs);
  waiting = slugs;
  if (state.value.status === "idle") state.value = { ...state.value, status: "loading" };
  await Promise.resolve();
  waiting = null;

  const asked = [...slugs];
  const pieces: string[][] = [];
  for (let start = 0; start === 0 || start < asked.length; start += ME_SUMMARY_MAX_COURSES) {
    pieces.push(asked.slice(start, start + ME_SUMMARY_MAX_COURSES));
  }
  try {
    const answers = await Promise.all(pieces.map((courseSlugs) => rpc.me.summary({ courseSlugs })));
    const first = answers[0];
    if (!first?.signedIn) {
      state.value = { status: "ready", summary: null, courses: {} };
      return;
    }
    // Keep earlier courses, except the ones asked now: those are replaced by what the answers hold (a course no
    // longer started is gone).
    const courses = Object.fromEntries(Object.entries(state.value.courses).filter(([slug]) => !slugs.has(slug)));
    for (const answer of answers) {
      if (answer.signedIn) for (const course of answer.courses) courses[course.slug] = course;
    }
    state.value = { status: "ready", summary: first, courses };
  } catch {
    state.value = { status: "failed", summary: null, courses: {} };
  }
}

/** The summary for the header and pages: `me` is null for a visitor, while loading and after an error. */
export function useMeSummary() {
  const state = useMeState();
  return {
    me: computed(() => state.value.summary),
    /** True from the page load until the answer (or error) arrives. */
    pending: computed(() => state.value.status === "idle" || state.value.status === "loading"),
    progressOf: (slug: string) => state.value.courses[slug] ?? null,
  };
}

/**
 * For a page: after it loads in the browser, adds its course slugs to the call, and again when they change (a new
 * search). Returns the same helpers as `useMeSummary`.
 */
export function useMeCourses(courseSlugs: () => readonly string[]) {
  onMounted(() => {
    void requestMeSummary({ courseSlugs: courseSlugs() });
    watch(
      courseSlugs,
      (slugs, before) => {
        if (slugs.join() !== before.join()) void requestMeSummary({ courseSlugs: slugs });
      },
    );
  });
  return useMeSummary();
}
