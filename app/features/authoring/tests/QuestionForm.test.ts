import { mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import type { QuestionInput } from "#shared/questions";
import QuestionForm from "~/features/authoring/components/QuestionForm.vue";
import { draftFrom, emptyDraft, firstProblem, toQuestionInput } from "~/features/authoring/utils/question-draft";

const ordering: QuestionInput = { type: "ordering", prompt: "Order", explanation: "Because", items: ["a", "b", "c"] };

describe("question drafts", () => {
  it("round-trip every field of the chosen type", () => {
    expect(toQuestionInput({ draft: draftFrom(ordering), withExplanation: true })).toEqual(ordering);
  });

  it("send no explanation for exam questions, or when it is blank", () => {
    expect(toQuestionInput({ draft: draftFrom(ordering), withExplanation: false }).explanation).toBeNull();
    expect(toQuestionInput({ draft: { ...draftFrom(ordering), explanation: "  " }, withExplanation: true }).explanation).toBeNull();
  });

  it("keep other types' fields when the type changes", () => {
    const draft = { ...draftFrom(ordering), type: "true_false" as const };
    expect(toQuestionInput({ draft, withExplanation: true })).toEqual({ type: "true_false", prompt: "Order", explanation: "Because", correct: true });
    expect(draft.items.map(({ text }) => text)).toEqual(["a", "b", "c"]);
  });

  it("name the first problem with the shared schema's message", () => {
    expect(firstProblem(toQuestionInput({ draft: emptyDraft(), withExplanation: true }))).toBe("Enter the question");
    expect(firstProblem(ordering)).toBeNull();
  });
});

describe("QuestionForm", () => {
  it("doesn't emit save while the question has a problem, and shows it", async () => {
    const wrapper = await mountSuspended(QuestionForm, { props: { pool: "lesson" } });
    await wrapper.find("form").trigger("submit");
    await flushPromises();
    expect(wrapper.emitted("save")).toBeUndefined();
    expect(wrapper.find("[data-testid=question-problem]").text()).toBe("Enter the question");
  });

  it("emits the question as written, and an exam question with its section and no explanation field", async () => {
    const initial: QuestionInput = { type: "single", prompt: "Pick", explanation: null, choices: [{ text: "A", correct: false }, { text: "B", correct: true }] };
    const lesson = await mountSuspended(QuestionForm, { props: { pool: "lesson", initial } });
    await lesson.find("form").trigger("submit");
    await flushPromises();
    expect(lesson.emitted("save")?.[0]).toEqual([initial, undefined]);

    const exam = await mountSuspended(QuestionForm, {
      props: { pool: "exam", initial, sectionItems: [{ label: "One", value: "s1" }, { label: "Two", value: "s2" }], initialSectionId: "s2" },
    });
    expect(exam.find("[aria-label=Explanation]").exists()).toBe(false);
    await exam.find("form").trigger("submit");
    await flushPromises();
    expect(exam.emitted("save")?.[0]).toEqual([initial, "s2"]);
  });
});
