import { mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { UApp } from "#components";
import { beforeEach, describe, expect, it } from "vitest";
import { defineComponent, h } from "vue";
import CourseImportNotice from "~/features/authoring/components/CourseImportNotice.vue";
import { useImportNotes } from "~/features/authoring/composables/useImportNotice";

// The notes of an import show once on the new draft's page, only for that draft, and say nothing when there is nothing.

const none = { unmatchedCategory: null, publishProblems: [], ignoredFiles: [] };

beforeEach(() => {
  useImportNotes().value = null;
});

async function mountNotice(courseId = "c-1") {
  const Host = defineComponent({ render: () => h(UApp, null, { default: () => h(CourseImportNotice, { courseId }) }) });
  return mountSuspended(Host);
}

describe("CourseImportNotice", () => {
  it("shows nothing without an import, for another course, or when the notes are empty", async () => {
    expect((await mountNotice()).find("[data-testid=course-import-notice]").exists()).toBe(false);
    useImportNotes().value = { courseId: "c-2", notes: { ...none, ignoredFiles: ["a.txt"] } };
    expect((await mountNotice()).find("[data-testid=course-import-notice]").exists()).toBe(false);
    useImportNotes().value = { courseId: "c-1", notes: none };
    expect((await mountNotice()).find("[data-testid=course-import-notice]").exists()).toBe(false);
  });

  it("says Replaced after a replace from a course file, and Imported as a draft after an import", async () => {
    const notes = { ...none, ignoredFiles: ["notes.txt"] };
    useImportNotes().value = { courseId: "c-1", notes };
    expect((await mountNotice()).get("[data-testid=course-import-notice]").text()).toContain("Imported as a draft");
    useImportNotes().value = { courseId: "c-1", notes, replaced: true };
    expect((await mountNotice()).get("[data-testid=course-import-notice]").text()).toContain("Replaced from the course file");
  });

  it("names the unmatched category, what blocks publishing and the ignored files", async () => {
    useImportNotes().value = {
      courseId: "c-1",
      notes: { unmatchedCategory: "Databases", publishProblems: ["CATEGORY_MISSING", "QUIZ_WITHOUT_QUESTIONS"], ignoredFiles: ["lessons/typo.md", "notes.txt"], moreIgnoredFiles: 2 },
    };
    const text = (await mountNotice()).get("[data-testid=course-import-notice]").text();
    expect(text).toContain("No category “Databases”: pick one before publishing.");
    expect(text).toContain("Every quiz lesson needs at least one question.");
    expect(text).not.toContain("Choose a category.");
    expect(text).toContain("4 files were in the zip but not used");
    expect(text).toContain("lessons/typo.md");
    expect(text).toContain("and 2 more.");
  });

  it("folds a long list of ignored files behind a button", async () => {
    const files = Array.from({ length: 8 }, (_, index) => `extra-${index}.txt`);
    useImportNotes().value = { courseId: "c-1", notes: { ...none, ignoredFiles: files } };
    const wrapper = await mountNotice();
    expect(wrapper.get("[data-testid=course-import-ignored]").text()).not.toContain("extra-0.txt");
    await wrapper.get("[data-testid=course-import-ignored-toggle]").trigger("click");
    expect(wrapper.get("[data-testid=course-import-ignored]").text()).toContain("extra-7.txt");
  });

  it("goes away when dismissed", async () => {
    useImportNotes().value = { courseId: "c-1", notes: { ...none, unmatchedCategory: "X" } };
    const wrapper = await mountNotice();
    await wrapper.get("[data-testid=course-import-notice] [data-slot=close]").trigger("click");
    await flushPromises();
    expect(useImportNotes().value).toBeNull();
    expect(wrapper.find("[data-testid=course-import-notice]").exists()).toBe(false);
  });
});
