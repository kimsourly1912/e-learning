import { ME_SUMMARY_MAX_COURSES } from "#shared/contracts/me";
import type { MeCourseProgress, MeSummaryView } from "#shared/contracts/me";
import { writeAuthorHint } from "~/features/auth";
import { useRpc } from "~/utils/rpc";

// The signed-in summary, asked once per page from the browser (decision 0041). Public pages are cached for everyone,
// so they render as a visitor sees them; this adds the learner's own numbers after the page is running. The header
// and the page both ask: their slugs are gathered in the same tick and sent as one call (in pieces of 50). Any
// failure leaves the signed-out look. Nothing here decides anything: the server did, and checks every request.

export type SignedInSummary = Extract<MeSummaryView, { signedIn: true }>;
type SavedProfile = NonNullable<SignedInSummary["profile"]>;

interface MeState {
  /** idle: not asked yet; loading: a call is on its way; ready: answered (visitor or learner); failed: any error. */
  status: "idle" | "loading" | "ready" | "failed";
  summary: SignedInSummary | null;
  /** Progress by course slug, for the courses asked so far that the learner started. */
  courses: Record<string, MeCourseProgress>;
  /**
   * The nickname and avatar the learner saved on this page (settings), and how many saves so far. An answer to a call
   * sent before the last save keeps these, so it can't bring the old avatar back.
   */
  saved?: { count: number; profile: SavedProfile };
  /** Set by a reset (sign-in, sign-out) until the answer: the hints are about the previous account, not this one. */
  switching?: boolean;
}

function useMeState() {
  return useState<MeState>("me:summary", () => ({ status: "idle", summary: null, courses: {} }));
}

let waiting: Set<string> | null = null;
/**
 * The course slugs of each page on screen (useMeCourses), so a reset asks for them again. Without this, a sign-in
 * check that changes the account after the page asked would leave the page with no progress (the course page's panel).
 */
const pageCourseSlugs = new Set<() => readonly string[]>();
/** Counts the resets (sign-in, sign-out): an answer to a call sent before the last one is for the old account. */
let epoch = 0;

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
  const savesAtSend = state.value.saved?.count ?? 0;
  const epochAtSend = epoch;

  const asked = [...slugs];
  const pieces: string[][] = [];
  for (let start = 0; start === 0 || start < asked.length; start += ME_SUMMARY_MAX_COURSES) {
    pieces.push(asked.slice(start, start + ME_SUMMARY_MAX_COURSES));
  }
  try {
    const answers = await Promise.all(pieces.map((courseSlugs) => rpc.me.summary({ courseSlugs })));
    if (epochAtSend !== epoch) return;
    const first = answers[0];
    writeAuthorHint(first?.signedIn === true && first.isAuthor);
    if (!first?.signedIn) {
      state.value = { status: "ready", summary: null, courses: {}, saved: state.value.saved };
      return;
    }
    // Keep earlier courses, except the ones asked now: those are replaced by what the answers hold (a course no
    // longer started is gone).
    const courses = Object.fromEntries(Object.entries(state.value.courses).filter(([slug]) => !slugs.has(slug)));
    for (const answer of answers) {
      if (answer.signedIn) for (const course of answer.courses) courses[course.slug] = course;
    }
    const { saved } = state.value;
    const summary = saved && saved.count !== savesAtSend ? { ...first, profile: saved.profile } : first;
    state.value = { status: "ready", summary, courses, saved };
  } catch {
    if (epochAtSend !== epoch) return;
    state.value = { status: "failed", summary: null, courses: {}, saved: state.value.saved };
  }
}

/**
 * Forgets the answer after the account changes (sign-in, sign-out) and asks again, with the course slugs of the pages
 * on screen. Until the new answer arrives the summary is pending, so the header holds its chip and avatar space and the
 * hints pick its link, instead of showing a member with the previous account's answer (a visitor's: no avatar, the
 * learner link). The header calls it.
 */
export function resetMeSummary() {
  if (import.meta.server) return;
  epoch += 1;
  useMeState().value = { status: "loading", summary: null, courses: {}, switching: true };
  void requestMeSummary({ courseSlugs: [...pageCourseSlugs].flatMap((courseSlugs) => courseSlugs()) });
}

/**
 * After the learner saves their nickname or avatar (settings), shows the saved values in the header at once. An answer
 * still on its way keeps them (see `saved`); with no answer and none coming, it asks.
 */
export function showSavedProfile(profile: SavedProfile) {
  const state = useMeState();
  const { summary, status } = state.value;
  const saved = { count: (state.value.saved?.count ?? 0) + 1, profile: { nickname: profile.nickname, avatarId: profile.avatarId } };
  state.value = { ...state.value, saved, summary: summary ? { ...summary, profile: saved.profile } : null };
  if (status === "idle" || status === "failed") void requestMeSummary();
}

/** The summary for the header and pages: `me` is null for a visitor, while loading and after an error. */
export function useMeSummary() {
  const state = useMeState();
  return {
    me: computed(() => state.value.summary),
    /** True from the page load until the answer (or error) arrives. */
    pending: computed(() => state.value.status === "idle" || state.value.status === "loading"),
    /** True from a sign-in or sign-out until the new answer: pending, and the author hint can't be trusted. */
    switching: computed(() => state.value.switching === true),
    progressOf: (slug: string) => state.value.courses[slug] ?? null,
  };
}

/**
 * For a page: after it loads in the browser, adds its course slugs to the call, and again when they change (a new
 * search). Returns the same helpers as `useMeSummary`.
 */
export function useMeCourses(courseSlugs: () => readonly string[]) {
  onMounted(() => {
    pageCourseSlugs.add(courseSlugs);
    void requestMeSummary({ courseSlugs: courseSlugs() });
    watch(
      courseSlugs,
      (slugs, before) => {
        if (slugs.join() !== before.join()) void requestMeSummary({ courseSlugs: slugs });
      },
    );
  });
  onBeforeUnmount(() => pageCourseSlugs.delete(courseSlugs));
  return useMeSummary();
}
