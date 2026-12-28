import { mockNuxtImport, mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { ORPCError } from "@orpc/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { refreshSignedIn, setSignedIn, useSignedIn, useSignedInCheck, useSignedInKnown } from "~/features/auth";
import VideoLesson from "~/features/learn/components/VideoLesson.vue";
import { requestMeSummary } from "~/features/me";
import { keepClosingBeat, takeClosingBeat } from "~/features/learn/utils/closing-beat";
import LessonPage from "~/pages/courses/[courseId]/[lessonId].vue";

const rpc = vi.hoisted(() => ({
  lesson: { getPublic: vi.fn() },
  learn: { lessonState: vi.fn() },
  progress: { completeDocument: vi.fn(), heartbeat: vi.fn(), carryover: vi.fn() },
  quiz: { get: vi.fn(), submit: vi.fn() },
  document: { download: vi.fn() },
  me: { summary: vi.fn() },
}));
const vimeo = vi.hoisted(() => ({
  on: vi.fn(),
  getCurrentTime: vi.fn(async () => 150),
  destroy: vi.fn(async () => {}),
}));
vi.mock("~/features/learn/utils/vimeo", () => ({ createVimeoPlayer: () => vimeo }));
const { reload: reloadDocument } = vi.hoisted(() => ({ reload: vi.fn() }));
mockNuxtImport("reloadNuxtApp", () => reloadDocument);
// The account check and the report button ask Better Auth who is signed in.
const { getSession } = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock("~/features/auth/utils/auth-client", () => ({ authClient: { getSession } }));
// Mounting moves the test app from "/" to a lesson, which the ad-boundary plugin turns into a page load; a test has none.
vi.mock("#shared/utils/ad-pages", async (importOriginal) => ({ ...(await importOriginal<typeof import("#shared/utils/ad-pages")>()), needsFullLoad: () => false }));
vi.mock("~/utils/rpc", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/rpc")>()), useRpc: () => rpc }));

const LESSON_ID = "11111111-1111-4111-8111-111111111111";
const VIDEO_ID = "22222222-2222-4222-8222-222222222222";
const QUIZ_ID = "33333333-3333-4333-8333-333333333333";
const COURSE_ID = "44444444-4444-4444-8444-444444444444";
const PAGE = `/courses/${COURSE_ID}/${LESSON_ID}`;

const view = {
  course: { id: COURSE_ID, title: "SQL basics", coverUrl: null },
  lesson: {
    id: LESSON_ID,
    type: "document",
    title: "Reading tables",
    durationSeconds: 300,
    video: null,
    description: "How to read a table.",
    hasPdf: true,
    document: { format: 2, nodes: [["h2", { id: "section-rows" }, "Rows"], ["p", {}, "A row is one record."]] },
  },
  canonicalPath: PAGE,
  sections: [
    {
      title: "Start",
      lessons: [
        { id: VIDEO_ID, type: "video", title: "Intro", durationSeconds: 60, needsAccount: false, href: `/courses/${COURSE_ID}/${VIDEO_ID}` },
        { id: LESSON_ID, type: "document", title: "Reading tables", durationSeconds: 300, needsAccount: false, href: PAGE },
        { id: QUIZ_ID, type: "quiz", title: "Check", durationSeconds: 120, needsAccount: true, href: `/courses/${COURSE_ID}/${QUIZ_ID}` },
      ],
    },
  ],
  lessonCount: 3,
  previous: { title: "Intro", type: "video", href: `/courses/${COURSE_ID}/${VIDEO_ID}` },
  next: { title: "Check", type: "quiz", href: `/courses/${COURSE_ID}/${QUIZ_ID}` },
};

const learnerState = {
  mode: "learner",
  completed: false,
  positionSeconds: 0,
  pdfAllowed: true,
  completedLessonIds: [VIDEO_ID],
  lessonCount: 3,
  completedCount: 1,
  percentDone: 33,
};

const mounted: { unmount: () => void }[] = [];

afterEach(() => {
  for (const wrapper of mounted.splice(0)) wrapper.unmount();
  clearNuxtData();
  sessionStorage.clear();
  localStorage.clear();
  takeClosingBeat();
});

beforeEach(async () => {
  vi.resetAllMocks();
  getSession.mockResolvedValue({ data: { user: { emailVerified: true } }, error: null });
  rpc.lesson.getPublic.mockResolvedValue(view);
  useState("learn:shown-lesson").value = null;
  useState("learn:kept-quizzes").value = {};
  setSignedIn(false);
  // The header asks the signed-in summary on a real page; it has answered here too.
  useState("me:summary").value = { status: "idle", summary: null, courses: {} };
  rpc.me.summary.mockResolvedValue({ signedIn: false });
  await requestMeSummary();
});

async function open() {
  const wrapper = await mountSuspended(LessonPage, { route: PAGE });
  mounted.push(wrapper);
  await flushPromises();
  return wrapper;
}

/** Opens the list of lessons from the bar. It is a dialog, so its rows are in the document and not in the page. */
async function openList(wrapper: Awaited<ReturnType<typeof open>>) {
  await wrapper.get("[data-testid=open-lessons]").trigger("click");
  await flushPromises();
}

function inList(testId: string) {
  return document.querySelector(`[role=dialog] [data-testid=${testId}]`);
}

async function openSignedIn(state: object = learnerState) {
  rpc.learn.lessonState.mockResolvedValue(state);
  useSignedIn().value = true;
  return open();
}

describe("public lesson page", () => {
  it("is a 404 for an address that is not two ids, without asking the server (decision 0054)", async () => {
    for (const route of ["/courses/sql/reading", `/courses/${COURSE_ID}/reading`, `/courses/sql/${LESSON_ID}`]) {
      mounted.push(await mountSuspended(LessonPage, { route }));
      expect(useError().value, route).toMatchObject({ statusCode: 404 });
      await clearError();
    }
    expect(rpc.lesson.getPublic).not.toHaveBeenCalled();
  });

  it("asks for the lower-case ids of an upper-case address", async () => {
    const wrapper = await mountSuspended(LessonPage, { route: PAGE.toUpperCase().replace("/COURSES/", "/courses/") });
    mounted.push(wrapper);
    expect(rpc.lesson.getPublic).toHaveBeenCalledWith({ courseId: COURSE_ID, lessonId: LESSON_ID });
  });

  it("draws the lesson for a visitor with the sign-up card at the end and asks nothing about them", async () => {
    const wrapper = await open();
    expect(rpc.lesson.getPublic).toHaveBeenCalledWith({ courseId: COURSE_ID, lessonId: LESSON_ID });
    expect(wrapper.get("h1").text()).toBe("Reading tables");
    expect(wrapper.get("[data-testid=lesson-document]").text()).toContain("A row is one record.");
    const card = wrapper.get("[data-testid=sign-up-prompt]");
    expect(card.text()).toContain("Sign up free to save your progress, take the quiz and earn a certificate.");
    expect(card.get("[data-testid=prompt-sign-up]").attributes("href")).toBe(`/sign-up?returnTo=${encodeURIComponent(PAGE)}`);
    expect(wrapper.find("[data-testid=mark-complete]").exists()).toBe(false);
    expect(wrapper.find("[data-testid=download-pdf]").exists()).toBe(false);
    expect(rpc.learn.lessonState).not.toHaveBeenCalled();
  });

  it("puts the sign-up card after the text, never in it", async () => {
    const wrapper = await open();
    const article = wrapper.get("[data-testid=document-lesson]").element;
    const text = wrapper.get("[data-testid=lesson-document]").element;
    const card = wrapper.get("[data-testid=sign-up-prompt]").element;
    expect(text.contains(card)).toBe(false);
    expect(text.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(article.contains(card)).toBe(true);
  });

  it("closes the sign-up card for this visit", async () => {
    const wrapper = await open();
    await wrapper.get("[data-testid=sign-up-prompt] button[aria-label]").trigger("click");
    await flushPromises();
    expect(wrapper.find("[data-testid=sign-up-prompt]").exists()).toBe(false);
    const again = await open();
    expect(again.find("[data-testid=sign-up-prompt]").exists()).toBe(false);
  });

  it("links Previous and Next and the outline to each lesson's own address", async () => {
    const wrapper = await open();
    expect(wrapper.get("[data-testid=previous-lesson]").attributes("href")).toBe(`/courses/${COURSE_ID}/${VIDEO_ID}`);
    expect(wrapper.get("[data-testid=next-lesson]").attributes("href")).toBe(`/courses/${COURSE_ID}/${QUIZ_ID}`);
    await openList(wrapper);
    expect(inList(`outline-lesson-${LESSON_ID}`)?.getAttribute("aria-current")).toBe("page");
    expect(inList(`outline-lesson-${QUIZ_ID}`)?.getAttribute("href")).toBe(`/courses/${COURSE_ID}/${QUIZ_ID}`);
    expect(inList("outline-exam")).toBeNull();
  });

  it("asks for a signed-in learner's state after load: Mark as complete, the PDF and the outline's ticks", async () => {
    const wrapper = await openSignedIn();
    expect(rpc.learn.lessonState).toHaveBeenCalledWith({ courseId: COURSE_ID, lessonId: LESSON_ID });
    expect(wrapper.find("[data-testid=sign-up-prompt]").exists()).toBe(false);
    expect(wrapper.find("[data-testid=mark-complete]").exists()).toBe(true);
    expect(wrapper.find("[data-testid=download-pdf]").exists()).toBe(true);
    await openList(wrapper);
    expect(inList(`outline-lesson-${VIDEO_ID}`)?.getAttribute("data-completed")).toBe("true");
    expect(inList(`outline-lesson-${LESSON_ID}`)?.getAttribute("data-completed")).toBe("false");
    expect(inList("course-percent")?.textContent).toContain("1 of 3 done · 33%");
  });

  it("marks the lesson complete through the server, then reads the state again", async () => {
    const wrapper = await openSignedIn();
    rpc.progress.completeDocument.mockResolvedValue({ completed: true, saved: true });
    rpc.learn.lessonState.mockResolvedValue({ ...learnerState, completed: true, completedLessonIds: [VIDEO_ID, LESSON_ID] });
    await wrapper.get("[data-testid=mark-complete]").trigger("click");
    await flushPromises();
    expect(rpc.progress.completeDocument).toHaveBeenCalledWith({ lessonId: LESSON_ID });
    expect(rpc.learn.lessonState).toHaveBeenCalledTimes(2);
    expect(wrapper.find("[data-testid=document-done]").exists()).toBe(true);
    await openList(wrapper);
    expect(inList(`outline-lesson-${LESSON_ID}`)?.getAttribute("data-completed")).toBe("true");
  });

  it("shows no PDF button when the server says no, even if the lesson has one", async () => {
    const wrapper = await openSignedIn({ ...learnerState, pdfAllowed: false });
    expect(wrapper.find("[data-testid=download-pdf]").exists()).toBe(false);
  });

  it("in the author's preview offers no Mark as complete", async () => {
    const wrapper = await openSignedIn({ ...learnerState, mode: "preview", completedLessonIds: [] });
    expect(wrapper.find("[data-testid=mark-complete]").exists()).toBe(false);
    expect(wrapper.find("[data-testid=document-preview-note]").exists()).toBe(true);
  });

  it("offers a retry when the state can't be read", async () => {
    rpc.learn.lessonState.mockRejectedValueOnce(new ORPCError("INTERNAL_SERVER_ERROR", { status: 500 }));
    useSignedIn().value = true;
    const wrapper = await open();
    expect(wrapper.find("[data-testid=lesson-state-failed]").exists()).toBe(true);
    rpc.learn.lessonState.mockResolvedValue(learnerState);
    await wrapper.get("[data-testid=lesson-state-failed] button").trigger("click");
    await flushPromises();
    expect(wrapper.find("[data-testid=mark-complete]").exists()).toBe(true);
  });

  it("falls back to the visitor view when the session has ended", async () => {
    rpc.learn.lessonState.mockRejectedValue(new ORPCError("UNAUTHENTICATED", { status: 401 }));
    useSignedIn().value = true;
    const wrapper = await open();
    expect(useSignedIn().value).toBe(false);
    expect(wrapper.find("[data-testid=sign-up-prompt]").exists()).toBe(true);
    expect(wrapper.find("[data-testid=mark-complete]").exists()).toBe(false);
  });
});

const VIDEO_PAGE = `/courses/${COURSE_ID}/${VIDEO_ID}`;
const QUIZ_PAGE = `/courses/${COURSE_ID}/${QUIZ_ID}`;
const videoView = {
  ...view,
  lesson: { ...view.lesson, id: VIDEO_ID, type: "video", title: "Intro", description: "", hasPdf: false, document: null, video: { source: "vimeo", ref: "76979871" } },
  canonicalPath: VIDEO_PAGE,
};
const quizView = {
  ...view,
  lesson: { ...view.lesson, id: QUIZ_ID, type: "quiz", title: "Check", description: "", hasPdf: false, document: null, video: null },
  canonicalPath: QUIZ_PAGE,
};
const quiz = {
  lessonId: QUIZ_ID,
  completed: false,
  questions: [{ id: "q1", version: 1, type: "fill_blank", prompt: "A row is one ___." }],
};

interface OpenAtOptions {
  route: string;
  page: object;
}

async function openAt(options: OpenAtOptions) {
  const { route, page } = options;
  rpc.lesson.getPublic.mockResolvedValue(page);
  const wrapper = await mountSuspended(LessonPage, { route, attachTo: document.body });
  mounted.push(wrapper);
  await settle();
  return wrapper;
}

/** The video and quiz parts are loaded on demand. */
async function settle() {
  await flushPromises();
  await vi.dynamicImportSettled();
  await flushPromises();
}

function signedInAs(state: object = learnerState) {
  rpc.learn.lessonState.mockResolvedValue(state);
  setSignedIn(true);
}

const iframe = (wrapper: Awaited<ReturnType<typeof openAt>>) => wrapper.find("iframe");
const robots = () => document.head.querySelector("meta[name=robots]")?.getAttribute("content") ?? null;

describe("a video on the public page", () => {
  it("has only an empty box until the server has said who is watching", async () => {
    // As the server renders it, and as the browser's hint alone would leave it.
    for (const known of [false, true]) {
      useSignedInKnown().value = known;
      useSignedIn().value = false;
      useSignedInCheck().value = "waiting";
      const wrapper = await openAt({ route: VIDEO_PAGE, page: videoView });
      expect(iframe(wrapper).exists()).toBe(false);
      expect(wrapper.find("[data-testid=video-player]").exists()).toBe(false);
      expect(wrapper.find("[data-testid=video-placeholder]").exists()).toBe(true);
      wrapper.unmount();
      mounted.pop();
    }
  });

  it("plays for a visitor from the start, with the 90% note and no state asked", async () => {
    const wrapper = await openAt({ route: VIDEO_PAGE, page: videoView });
    expect(iframe(wrapper).attributes("src")).toContain("#t=0s");
    expect(wrapper.find("[data-testid=video-90-note]").exists()).toBe(true);
    expect(rpc.learn.lessonState).not.toHaveBeenCalled();
    expect(wrapper.find("[data-testid=report-course]").exists()).toBe(false);
  });

  it("waits for a learner's state, then starts where the server credited them", async () => {
    let answer: (value: unknown) => void = () => {};
    rpc.learn.lessonState.mockReturnValue(new Promise((resolve) => {
      answer = resolve;
    }));
    setSignedIn(true);
    const wrapper = await openAt({ route: VIDEO_PAGE, page: videoView });
    expect(iframe(wrapper).exists()).toBe(false);
    answer({ ...learnerState, positionSeconds: 120 });
    await settle();
    expect(iframe(wrapper).attributes("src")).toContain("#t=120s");
  });

  it("keeps the player and its start through a reload and a failed one", async () => {
    signedInAs({ ...learnerState, positionSeconds: 120 });
    const wrapper = await openAt({ route: VIDEO_PAGE, page: videoView });
    const src = iframe(wrapper).attributes("src");
    const element = iframe(wrapper).element;

    rpc.learn.lessonState.mockResolvedValue({ ...learnerState, completed: true, positionSeconds: 250 });
    wrapper.findComponent(VideoLesson).vm.$emit("completed");
    await settle();
    expect(wrapper.find("[data-testid=video-done]").exists()).toBe(true);
    expect(iframe(wrapper).element).toBe(element);
    expect(iframe(wrapper).attributes("src")).toBe(src);

    rpc.learn.lessonState.mockRejectedValue(new ORPCError("INTERNAL_SERVER_ERROR", { status: 500 }));
    wrapper.findComponent(VideoLesson).vm.$emit("completed");
    await settle();
    expect(iframe(wrapper).element).toBe(element);
    expect(wrapper.find("[data-testid=video-done]").exists()).toBe(true);
    expect(wrapper.find("[data-testid=lesson-state-failed]").exists()).toBe(false);
  });

  it("offers a retry, never a visitor's player, when a learner's state can't be read", async () => {
    rpc.learn.lessonState.mockRejectedValueOnce(new ORPCError("INTERNAL_SERVER_ERROR", { status: 500 }));
    setSignedIn(true);
    const wrapper = await openAt({ route: VIDEO_PAGE, page: videoView });
    expect(iframe(wrapper).exists()).toBe(false);
    rpc.learn.lessonState.mockResolvedValue(learnerState);
    await wrapper.get("[data-testid=lesson-state-failed] button").trigger("click");
    await settle();
    expect(iframe(wrapper).exists()).toBe(true);
  });

  it("shows the owner the preview banner", async () => {
    signedInAs({ ...learnerState, mode: "preview" });
    const wrapper = await openAt({ route: VIDEO_PAGE, page: videoView });
    expect(wrapper.find("[data-testid=preview-banner]").exists()).toBe(true);
    expect(wrapper.find("[data-testid=video-90-note]").exists()).toBe(false);
    expect(wrapper.find("[data-testid=report-course]").exists()).toBe(false);
  });

  it("carries the videos watched as a visitor over before it asks for the state", async () => {
    localStorage.setItem("elearning:watched-videos:v1", JSON.stringify({ [LESSON_ID]: COURSE_ID }));
    const order: string[] = [];
    rpc.progress.carryover.mockImplementation(async () => {
      order.push("carryover");
      return { carriedOver: 1 };
    });
    rpc.learn.lessonState.mockImplementation(async () => {
      order.push("state");
      return learnerState;
    });
    setSignedIn(true);
    await openAt({ route: VIDEO_PAGE, page: videoView });
    expect(order).toEqual(["carryover", "state"]);
  });

  it("asks the state again when the video just left turns out completed", async () => {
    let beatAnswers: (completed: boolean) => void = () => {};
    keepClosingBeat(new Promise((resolve) => {
      beatAnswers = resolve;
    }));
    signedInAs();
    await openAt({ route: VIDEO_PAGE, page: videoView });
    expect(rpc.learn.lessonState).toHaveBeenCalledTimes(1);
    beatAnswers(true);
    await settle();
    expect(rpc.learn.lessonState).toHaveBeenCalledTimes(2);
  });

  it("keeps the last beat of the video being left, for the next page", async () => {
    signedInAs();
    const wrapper = await openAt({ route: VIDEO_PAGE, page: videoView });
    rpc.progress.heartbeat.mockResolvedValue({ positionSeconds: 150, completed: true, saved: true });
    vimeo.on.mock.calls.find(([name]) => name === "play")![1]();
    wrapper.unmount();
    mounted.pop();
    await expect(takeClosingBeat()).resolves.toBe(true);
  });
});

describe("a quiz on the public page", () => {
  it("asks a visitor to sign up and never asks the server for the questions", async () => {
    const wrapper = await openAt({ route: QUIZ_PAGE, page: quizView });
    expect(wrapper.get("[data-testid=sign-up-prompt]").text()).toContain("Sign up free to take this quiz.");
    expect(wrapper.find("[data-testid=quiz-lesson]").exists()).toBe(false);
    expect(rpc.quiz.get).not.toHaveBeenCalled();
  });

  it("gives a learner the questions and the course report button", async () => {
    signedInAs();
    rpc.quiz.get.mockResolvedValue(quiz);
    const wrapper = await openAt({ route: QUIZ_PAGE, page: quizView });
    expect(wrapper.find("[data-testid=quiz-question-1]").exists()).toBe(true);
    expect(wrapper.find("[data-testid=sign-up-prompt]").exists()).toBe(false);
    expect(wrapper.find("[data-testid=report-course]").exists()).toBe(true);
  });

  it("offers an admin no course report", async () => {
    rpc.me.summary.mockResolvedValue({ signedIn: true, isAdmin: true, isAuthor: false, applicationsOpen: false, applicationStatus: "none", courses: [], ownedCourseIds: [] });
    await requestMeSummary();
    signedInAs();
    rpc.quiz.get.mockResolvedValue(quiz);
    const wrapper = await openAt({ route: QUIZ_PAGE, page: quizView });
    expect(wrapper.find("[data-testid=quiz-question-1]").exists()).toBe(true);
    expect(wrapper.find("[data-testid=report-course]").exists()).toBe(false);
  });

  it("keeps the answers for a learner who looks at another lesson, and drops them on sign-out", async () => {
    signedInAs();
    rpc.quiz.get.mockResolvedValue(quiz);
    const first = await openAt({ route: QUIZ_PAGE, page: quizView });
    await first.get("[data-testid=quiz-question-1] input").setValue("record");
    first.unmount();
    mounted.pop();

    const again = await openAt({ route: QUIZ_PAGE, page: quizView });
    expect((again.get("[data-testid=quiz-question-1] input").element as HTMLInputElement).value).toBe("record");
    expect(rpc.quiz.get).toHaveBeenCalledTimes(1);
    again.unmount();
    mounted.pop();

    setSignedIn(false);
    signedInAs();
    const after = await openAt({ route: QUIZ_PAGE, page: quizView });
    expect((after.get("[data-testid=quiz-question-1] input").element as HTMLInputElement).value).toBe("");
    expect(rpc.quiz.get).toHaveBeenCalledTimes(2);
  });

  it("drops the answers of a sent try", async () => {
    signedInAs();
    rpc.quiz.get.mockResolvedValue(quiz);
    rpc.quiz.submit.mockResolvedValue({ passed: false, scorePercent: 0, correctCount: 0, questionCount: 1, results: [], completed: false, saved: true });
    const first = await openAt({ route: QUIZ_PAGE, page: quizView });
    await first.get("[data-testid=quiz-question-1] input").setValue("record");
    await first.get("[data-testid=quiz-submit]").trigger("click");
    await settle();
    first.unmount();
    mounted.pop();
    await openAt({ route: QUIZ_PAGE, page: quizView });
    expect(rpc.quiz.get).toHaveBeenCalledTimes(2);
  });
});

describe("moving between lessons", () => {
  it("keeps videos and quizzes out of search, and not readings", async () => {
    for (const [route, page, expected] of [[VIDEO_PAGE, videoView, "noindex"], [QUIZ_PAGE, quizView, "noindex"], [PAGE, view, null]] as const) {
      const wrapper = await openAt({ route, page });
      await vi.waitFor(() => expect(robots(), route).toBe(expected));
      wrapper.unmount();
      mounted.pop();
    }
  });

  it("puts the focus on the new title after a move, not on the first lesson", async () => {
    const first = await openAt({ route: PAGE, page: view });
    expect(document.activeElement).toBe(document.body);
    first.unmount();
    mounted.pop();
    const next = await openAt({ route: VIDEO_PAGE, page: videoView });
    expect(document.activeElement).toBe(next.get("h1").element);
  });

  it("loads the address again, as a new document, when the course stopped being published", async () => {
    rpc.lesson.getPublic.mockRejectedValue(new ORPCError("COURSE_NOT_FOUND", { status: 404 }));
    void mountSuspended(LessonPage, { route: PAGE });
    await vi.waitFor(() => expect(reloadDocument).toHaveBeenCalledWith({ path: PAGE }));
  });
});

/** A browser that has loaded its hint and is still waiting for the account check, which then gets no answer. */
function pageLoadWithHint(signedIn: boolean) {
  useSignedIn().value = signedIn;
  useSignedInKnown().value = true;
  useSignedInCheck().value = "waiting";
  getSession.mockResolvedValue({ data: null, error: { status: 500 } });
}

describe("when the account check gets no answer", () => {
  it.each([true, false])("a learner (hint %s) still gets their player where they stopped, and it saves", async (hint) => {
    pageLoadWithHint(hint);
    await refreshSignedIn();
    rpc.learn.lessonState.mockResolvedValue({ ...learnerState, positionSeconds: 120 });
    rpc.progress.heartbeat.mockResolvedValue({ positionSeconds: 150, completed: false, saved: true });
    const wrapper = await openAt({ route: VIDEO_PAGE, page: videoView });
    expect(iframe(wrapper).attributes("src")).toContain("#t=120s");
    vimeo.on.mock.calls.find(([name]) => name === "play")![1]();
    await settle();
    expect(rpc.progress.heartbeat).toHaveBeenCalledWith({ lessonId: VIDEO_ID, positionSeconds: 150 });
  });

  it("gives a visitor their player once the lesson's state says there is no session", async () => {
    pageLoadWithHint(false);
    await refreshSignedIn();
    rpc.learn.lessonState.mockRejectedValue(new ORPCError("UNAUTHENTICATED", { status: 401 }));
    const wrapper = await openAt({ route: VIDEO_PAGE, page: videoView });
    expect(iframe(wrapper).attributes("src")).toContain("#t=0s");
    expect(wrapper.find("[data-testid=video-90-note]").exists()).toBe(true);
  });

  it.each([["video", VIDEO_PAGE, videoView], ["quiz", QUIZ_PAGE, quizView]] as const)("shows Try again on a %s when the state fails too, never a visitor's view", async (_type, route, page) => {
    pageLoadWithHint(false);
    await refreshSignedIn();
    rpc.learn.lessonState.mockRejectedValue(new ORPCError("INTERNAL_SERVER_ERROR", { status: 500 }));
    rpc.quiz.get.mockResolvedValue(quiz);
    const wrapper = await openAt({ route, page });
    expect(iframe(wrapper).exists()).toBe(false);
    expect(wrapper.find("[data-testid=sign-up-prompt]").exists()).toBe(false);
    rpc.learn.lessonState.mockResolvedValue(learnerState);
    await wrapper.get("[data-testid=lesson-state-failed] button").trigger("click");
    await settle();
    expect(wrapper.find("[data-testid=video-player], [data-testid=quiz-lesson]").exists()).toBe(true);
  });

  it("keeps a learner's player and ticks when the state answered first", async () => {
    pageLoadWithHint(true);
    rpc.learn.lessonState.mockResolvedValue(learnerState);
    const wrapper = await openAt({ route: VIDEO_PAGE, page: videoView });
    const element = iframe(wrapper).element;
    await refreshSignedIn();
    await settle();
    expect(useSignedIn().value).toBe(true);
    expect(iframe(wrapper).element).toBe(element);
    await openList(wrapper);
    expect(inList(`outline-lesson-${VIDEO_ID}`)?.getAttribute("data-completed")).toBe("true");
  });

  it("still gives a learner the quiz's questions", async () => {
    pageLoadWithHint(true);
    await refreshSignedIn();
    rpc.learn.lessonState.mockResolvedValue(learnerState);
    rpc.quiz.get.mockResolvedValue(quiz);
    const wrapper = await openAt({ route: QUIZ_PAGE, page: quizView });
    expect(wrapper.find("[data-testid=quiz-question-1]").exists()).toBe(true);
  });
});
