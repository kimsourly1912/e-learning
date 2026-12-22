import { mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import ApiKeyGuide from "~/features/api-keys/components/ApiKeyGuide.vue";
import { GUIDE_ANSWERS, guideCommands } from "~/features/api-keys/utils/guide";

// The "Use an API key" guide on /course-format: every heading the owner asked for, the PowerShell and macOS/Linux
// commands with the site's own address, a Copy button on each command and the plain-words answers table.

const SITE = "https://staging.example.test";

describe("guideCommands", () => {
  const commands = guideCommands({ siteUrl: `${SITE}/` });

  it("uses the given address (no double slash) in every call, and never learn.angder.app", () => {
    for (const [name, text] of Object.entries(commands)) {
      expect(text, name).not.toContain("learn.angder.app");
      expect(text, name).not.toContain(`${SITE}//`);
    }
    expect(commands.importUnix).toContain(`${SITE}/api/v1/courses/import`);
    expect(commands.replaceUnix).toContain(`${SITE}/api/v1/courses/replace?courseId=YOUR_COURSE_ID&expectedVersion=YOUR_VERSION"`);
    expect(commands.replaceUpdateUnix).toContain("&expectedVersion=YOUR_VERSION&updateId=YOUR_UPDATE_ID\"");
    expect(commands.replaceUpdatePowerShell).toContain("&updateId=YOUR_UPDATE_ID\"");
    expect(commands.listUnix).toContain(`${SITE}/api/v1/courses -H`);
    expect(commands.checkUnix).toContain(`${SITE}/api/course-format/v1/check`);
    expect(commands.agentSentence).toContain(`${SITE}/course-format/SKILL.md`);
  });

  it("holds the PowerShell and the macOS/Linux forms, with the key only from the environment variable", () => {
    expect(commands.setKeyPowerShell).toBe('$env:ELEARNING_API_KEY = "el_..."');
    expect(commands.setKeyUnix).toBe("export ELEARNING_API_KEY=el_...");
    expect(commands.zipPowerShell).toContain("tar.exe -a -cf ..\\my-course.zip *");
    expect(commands.zipUnix).toContain("zip -r ../my-course.zip .");
    expect(commands.importPowerShell).toContain("curl.exe");
    expect(commands.importPowerShell).toContain("$env:ELEARNING_API_KEY");
    expect(commands.importUnix).toContain("$ELEARNING_API_KEY");
    for (const text of Object.values(commands)) expect(text).not.toMatch(/el_[A-Za-z0-9]{8,}/);
  });
});

describe("ApiKeyGuide", () => {
  async function render() {
    const wrapper = await mountSuspended(ApiKeyGuide);
    await flushPromises();
    return wrapper;
  }

  it("renders its anchor heading and every part, in the asked order", async () => {
    const wrapper = await render();
    expect(wrapper.get("h2#use-an-api-key").text()).toBe("Use an API key");
    const headings = wrapper.findAll("h3").map((heading) => heading.text());
    expect(headings).toEqual([
      "What a key is for",
      "What a key can do and can't do",
      "Make a key",
      "Keep it safe",
      "Give it to an AI agent",
      "Do it yourself",
      "What you get back",
      "Common answers",
      "If a key leaks",
    ]);
  });

  it("shows the PowerShell and macOS/Linux commands, each in a block with a Copy button", async () => {
    const wrapper = await render();
    const blocks = wrapper.findAll("[data-testid=guide-code]").map((block) => block.text());
    expect(blocks.some((text) => text === '$env:ELEARNING_API_KEY = "el_..."')).toBe(true);
    expect(blocks.some((text) => text === "export ELEARNING_API_KEY=el_...")).toBe(true);
    expect(blocks.some((text) => text.includes("tar.exe -a -cf ..\\my-course.zip *"))).toBe(true);
    expect(blocks.some((text) => text.includes("curl.exe") && text.includes("/api/v1/courses/replace"))).toBe(true);
    expect(blocks.some((text) => text.includes("zip -r ../my-course.zip ."))).toBe(true);
    expect(wrapper.findAll("[data-testid=guide-copy]")).toHaveLength(blocks.length);
    expect(wrapper.text()).toContain("Windows (PowerShell)");
    expect(wrapper.text()).toContain("macOS and Linux");
  });

  it("explains the limits of a key and the answers 401, 403, 409 and 429", async () => {
    const wrapper = await render();
    const text = wrapper.text();
    expect(text).toContain("can never publish, delete, edit single lessons, or read lessons, questions or answers");
    expect(text).toContain("shown only one time");
    // Said twice: what a key can do, and what a leaked one shows (decision 0073).
    expect(text).toContain("see a list of your courses with their titles, drafts included");
    expect(text).toContain("have seen the titles of all your courses");
    expect(GUIDE_ANSWERS.find((answer) => answer.status === "409")!.todo).toMatch(/List your courses.*editedOnSite is true/);
    const rows = wrapper.findAll("[data-testid=api-key-guide-answers] tbody tr").map((row) => row.get("td").text());
    expect(rows).toEqual(["401", "403", "409", "429"]);
    expect(GUIDE_ANSWERS.find((answer) => answer.status === "429")!.means).toContain("30 calls");
    expect(GUIDE_ANSWERS.find((answer) => answer.status === "429")!.means).toContain("20 calls a minute");
  });
});
