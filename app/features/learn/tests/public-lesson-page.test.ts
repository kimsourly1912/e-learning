import { mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { ORPCError } from "@orpc/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSignedIn, useSignedInKnown } from "~/features/auth";
import LessonPage from "~/pages/courses/[courseId]/[lessonId].vue";

const rpc = vi.hoisted(() => ({
  lesson: { getPublic: vi.fn() },
  learn: { lessonState: vi.fn() },
  progress: { completeDocument: vi.fn() },
  document: { download: vi.fn() },
}));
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
        { id: VIDEO_ID, type: "video", title: "Intro", durationSeconds: 60, needsAccount: false, href: `/learn/${COURSE_ID}/${VIDEO_ID}` },
        { id: LESSON_ID, type: "document", title: "Reading tables", durationSeconds: 300, needsAccount: false, href: PAGE },
        { id: QUIZ_ID, type: "quiz", title: "Check", durationSeconds: 120, needsAccount: true, href: `/learn/${COURSE_ID}/${QUIZ_ID}` },
      ],
    },
  ],
  lessonCount: 3,
  previous: { title: "Intro", type: "video", href: `/learn/${COURSE_ID}/${VIDEO_ID}` },
  next: { title: "Check", type: "quiz", href: `/learn/${COURSE_ID}/${QUIZ_ID}` },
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
});

beforeEach(() => {
  vi.resetAllMocks();
  rpc.lesson.getPublic.mockResolvedValue(view);
  useSignedIn().value = false;
  useSignedInKnown().value = true;
});

async function open() {
  const wrapper = await mountSuspended(LessonPage, { route: PAGE });
  mounted.push(wrapper);
  await flushPromises();
  return wrapper;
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

  it("is a 404 for a lesson with no document, until part B of decision 0083 draws videos and quizzes", async () => {
    rpc.lesson.getPublic.mockResolvedValue({ ...view, lesson: { ...view.lesson, id: VIDEO_ID, type: "video", video: { source: "youtube", ref: "dQw4w9WgXcQ" }, document: null } });
    mounted.push(await mountSuspended(LessonPage, { route: `/courses/${COURSE_ID}/${VIDEO_ID}` }));
    expect(useError().value).toMatchObject({ statusCode: 404 });
    await clearError();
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
    expect(wrapper.get("[data-testid=previous-lesson]").attributes("href")).toBe(`/learn/${COURSE_ID}/${VIDEO_ID}`);
    expect(wrapper.get("[data-testid=next-lesson]").attributes("href")).toBe(`/learn/${COURSE_ID}/${QUIZ_ID}`);
    expect(wrapper.get(`[data-testid=outline-lesson-${LESSON_ID}]`).attributes("aria-current")).toBe("page");
    expect(wrapper.get(`[data-testid=outline-lesson-${QUIZ_ID}]`).attributes("href")).toBe(`/learn/${COURSE_ID}/${QUIZ_ID}`);
    expect(wrapper.find("[data-testid=outline-exam]").exists()).toBe(false);
  });

  it("asks for a signed-in learner's state after load: Mark as complete, the PDF and the outline's ticks", async () => {
    const wrapper = await openSignedIn();
    expect(rpc.learn.lessonState).toHaveBeenCalledWith({ courseId: COURSE_ID, lessonId: LESSON_ID });
    expect(wrapper.find("[data-testid=sign-up-prompt]").exists()).toBe(false);
    expect(wrapper.find("[data-testid=mark-complete]").exists()).toBe(true);
    expect(wrapper.find("[data-testid=download-pdf]").exists()).toBe(true);
    expect(wrapper.get(`[data-testid=outline-lesson-${VIDEO_ID}]`).attributes("data-completed")).toBe("true");
    expect(wrapper.get(`[data-testid=outline-lesson-${LESSON_ID}]`).attributes("data-completed")).toBe("false");
    expect(wrapper.get("[data-testid=course-percent]").text()).toContain("1 of 3 done · 33%");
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
    expect(wrapper.get(`[data-testid=outline-lesson-${LESSON_ID}]`).attributes("data-completed")).toBe("true");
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
