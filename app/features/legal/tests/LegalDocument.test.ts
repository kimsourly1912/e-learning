import { mountSuspended } from "@nuxt/test-utils/runtime";
import { describe, expect, it } from "vitest";
import LegalDocument from "~/features/legal/components/LegalDocument.vue";

describe("LegalDocument", () => {
  it("says the text is being written until the owner has written it", async () => {
    const wrapper = await mountSuspended(LegalDocument, { props: { title: "Privacy policy", text: { published: false, blocks: [] } } });
    expect(wrapper.get("h1").text()).toBe("Privacy policy");
    expect(wrapper.get("[data-testid=legal-placeholder]").text()).toContain("being written");
    expect(wrapper.find("[data-testid=legal-text]").exists()).toBe(false);
  });

  it("shows the owner's text as plain elements, never as markup", async () => {
    const wrapper = await mountSuspended(LegalDocument, {
      props: {
        title: "Terms of use",
        text: {
          published: true,
          blocks: [
            { type: "heading", level: 1, text: "Who we are" },
            { type: "paragraph", text: "<img src=x onerror=alert(1)> Backups are kept 30 days." },
            { type: "list", items: ["One", "Two"] },
          ],
        },
      },
    });
    expect(wrapper.get("h2").text()).toBe("Who we are");
    expect(wrapper.findAll("li").map((item) => item.text())).toEqual(["One", "Two"]);
    expect(wrapper.find("img").exists()).toBe(false);
    expect(wrapper.get("p").text()).toContain("<img src=x onerror=alert(1)>");
  });
});
