import { mountSuspended } from "@nuxt/test-utils/runtime";
import { describe, expect, it } from "vitest";
import type { ApiKeyView } from "#shared/contracts/api-key";
import ApiKeyList from "~/features/api-keys/components/ApiKeyList.vue";

const NOW = Date.UTC(2026, 11, 19, 12);
const DAY = 86_400_000;

function key(overrides: Partial<ApiKeyView>): ApiKeyView {
  return {
    id: "k1",
    name: "Claude Code",
    start: "el_ab12cd",
    scopes: ["course:import"],
    createdAt: NOW - 2 * DAY,
    expiresAt: NOW + 28 * DAY,
    lastUsedAt: null,
    ...overrides,
  };
}

async function mountList(keys: ApiKeyView[]) {
  return mountSuspended(ApiKeyList, { props: { keys, now: NOW } });
}

describe("ApiKeyList", () => {
  it("shows name, first characters, scopes in words, created, expires and last used", async () => {
    const wrapper = await mountList([key({ scopes: ["course:import", "course:replace"], lastUsedAt: NOW - DAY })]);
    const row = wrapper.get("[data-testid=api-key-row]");
    expect(row.get("[data-testid=api-key-name]").text()).toBe("Claude Code");
    expect(row.get("[data-testid=api-key-start]").text()).toBe("el_ab12cd…");
    expect(row.get("[data-testid=api-key-scopes]").text()).toBe("Import as new draftReplace drafts");
    expect(row.get("[data-testid=api-key-created]").text()).toMatch(/\d{4}/);
    expect(row.get("[data-testid=api-key-expires]").text()).toMatch(/\d{4}/);
    expect(row.get("[data-testid=api-key-last-used]").text()).not.toContain("Never");
  });

  it("says Never for a key that was never used, and shows only the import scope for a default key", async () => {
    const wrapper = await mountList([key({})]);
    expect(wrapper.get("[data-testid=api-key-last-used]").text()).toContain("Never");
    expect(wrapper.get("[data-testid=api-key-scopes]").text()).toBe("Import as new draft");
  });

  it("labels only the key whose expiry has passed as Expired, and still lets it be revoked", async () => {
    const wrapper = await mountList([key({ id: "old", name: "Old", expiresAt: NOW - DAY }), key({ id: "new", name: "New" })]);
    const rows = wrapper.findAll("[data-testid=api-key-row]");
    expect(rows[0]!.find("[data-testid=api-key-expired]").text()).toBe("Expired");
    expect(rows[1]!.find("[data-testid=api-key-expired]").exists()).toBe(false);
    expect(rows[0]!.get("[data-testid=api-key-revoke]").attributes("disabled")).toBeUndefined();
  });

  it("marks a key that ends within 7 days, not a later one or one that has ended", async () => {
    const wrapper = await mountList([key({ id: "a", expiresAt: NOW + 7 * DAY }), key({ id: "b", expiresAt: NOW + 7 * DAY + 1 }), key({ id: "c", expiresAt: NOW })]);
    expect(wrapper.findAll("[data-testid=api-key-row]").map((row) => row.find("[data-testid=api-key-ends-soon]").exists())).toEqual([true, false, false]);
  });

  it("asks to revoke the row's own key", async () => {
    const wrapper = await mountList([key({ id: "a", name: "A" }), key({ id: "b", name: "B" })]);
    await wrapper.findAll("[data-testid=api-key-revoke]")[1]!.trigger("click");
    expect(wrapper.emitted("revoke")).toEqual([[expect.objectContaining({ id: "b" })]]);
  });
});
