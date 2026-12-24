import { mountSuspended } from "@nuxt/test-utils/runtime";
import { describe, expect, it } from "vitest";
import PublicOutline from "~/features/catalog/components/PublicOutline.vue";

// The course page's outline: one link per row, named after its lesson, and the whole row is its target. Signed in or
// not may not be known yet: then a locked quiz holds both links and the <html> class shows one (decision 0043).

const VIDEO = "11111111-1111-4111-8111-111111111111";
const READING = "22222222-2222-4222-8222-222222222222";
const QUIZ = "33333333-3333-4333-8333-333333333333";

const sections = [
  {
    title: "Basics",
    lessons: [
      { id: VIDEO, type: "video" as const, title: "Colors and layout", durationSeconds: 600, needsAccount: false, href: "/lesson/video" },
      { id: READING, type: "document" as const, title: "Reading notes", durationSeconds: 300, needsAccount: false, href: "/lesson/reading" },
      { id: QUIZ, type: "quiz" as const, title: "Check yourself", durationSeconds: 120, needsAccount: true, href: "/lesson/quiz" },
    ],
  },
];

async function rows(signedIn: boolean | null) {
  const wrapper = await mountSuspended(PublicOutline, { props: { sections, signedIn } });
  return { wrapper, rows: wrapper.findAll("li") };
}

function links(row: Awaited<ReturnType<typeof rows>>["rows"][number]) {
  return row.findAll("a").map((link) => ({
    name: link.attributes("aria-label"),
    text: link.text(),
    href: link.attributes("href"),
    shownFor: link.classes().find((name) => name === "visitor-only" || name === "signed-in-only"),
    coversRow: link.classes().includes("after:absolute") && link.classes().includes("after:inset-0"),
  }));
}

const openVideo = { name: "Open: Colors and layout", text: "Open", href: "/lesson/video", shownFor: undefined, coversRow: true };
const openReading = { name: "Open: Reading notes", text: "Open", href: "/lesson/reading", shownFor: undefined, coversRow: true };
const openQuiz = { name: "Open: Check yourself", text: "Open", href: "/lesson/quiz", shownFor: undefined, coversRow: true };
const lockedQuiz = {
  name: "Sign up free to take this quiz. Check yourself",
  text: "Sign up free to take this quiz.",
  href: "/sign-up?returnTo=%2Flesson%2Fquiz",
  shownFor: undefined,
  coversRow: true,
};

describe("PublicOutline", () => {
  it("gives a visitor one link per row, and a sign-up link on a quiz", async () => {
    const { rows: found } = await rows(false);
    expect(found.map(links)).toEqual([[openVideo], [openReading], [lockedQuiz]]);
  });

  it("opens every lesson for someone signed in", async () => {
    const { rows: found } = await rows(true);
    expect(found.map(links)).toEqual([[openVideo], [openReading], [openQuiz]]);
  });

  it("holds both quiz links while it isn't known, each for one kind of visitor", async () => {
    const { rows: found } = await rows(null);
    expect(found.map(links)).toEqual([
      [openVideo],
      [openReading],
      [{ ...lockedQuiz, shownFor: "visitor-only" }, { ...openQuiz, shownFor: "signed-in-only" }],
    ]);
  });

  it("ticks a done lesson and says so in its link's name, and no other", async () => {
    const wrapper = await mountSuspended(PublicOutline, { props: { sections, signedIn: true, completedLessonIds: [VIDEO] } });
    const found = wrapper.findAll("li");
    expect(found.map((row) => row.attributes("data-completed"))).toEqual(["true", "false", "false"]);
    expect(found.map(links)).toEqual([[{ ...openVideo, name: "Open: Colors and layout. Done" }], [openReading], [openQuiz]]);
    expect(found.map((row) => row.find(".text-success").exists())).toEqual([true, false, false]);
    expect(found[0]?.find(".text-success").classes()).toContain("size-5");
    expect(found[0]?.text()).toContain("Video · 10m");
    // The row says it once: the tick has no name of its own.
    expect(found[0]?.find(".text-success").attributes("aria-label")).toBeUndefined();
  });

  it.each([
    ["signed out", false],
    ["not known yet", null],
  ])("shows no tick when %s", async (_, signedIn) => {
    const { wrapper, rows: found } = await rows(signedIn);
    expect(found.map((row) => row.attributes("data-completed"))).toEqual(["false", "false", "false"]);
    expect(wrapper.find(".text-success").exists()).toBe(false);
    for (const link of found.flatMap(links)) expect(link.name).not.toContain("Done");
  });

  it("keeps each row the link's containing box, and the type and time readable", async () => {
    const { wrapper, rows: found } = await rows(false);
    for (const row of found) expect(row.classes()).toContain("relative");
    expect(found[0]?.text()).toContain("Video · 10m");
    expect(wrapper.html()).not.toContain("text-dimmed");
  });
});
