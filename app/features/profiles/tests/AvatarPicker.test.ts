import { mountSuspended } from "@nuxt/test-utils/runtime";
import { describe, expect, it } from "vitest";
import { AVATAR_IDS } from "#shared/profiles";
import AvatarPicker from "~/features/profiles/components/AvatarPicker.vue";

describe("AvatarPicker", () => {
  it("shows every preset avatar and marks the chosen one", async () => {
    const wrapper = await mountSuspended(AvatarPicker, { props: { modelValue: "fox" } });
    const radios = wrapper.findAll("input[type=radio]");
    expect(radios).toHaveLength(AVATAR_IDS.length);
    const checked = radios.filter((radio) => (radio.element as HTMLInputElement).checked);
    expect(checked.map((radio) => radio.attributes("value"))).toEqual(["fox"]);
  });

  it("emits the avatar the learner picks", async () => {
    const wrapper = await mountSuspended(AvatarPicker, { props: { modelValue: "owl" } });
    await wrapper.find("input[value=cat]").setValue(true);
    expect(wrapper.emitted("update:modelValue")?.at(-1)).toEqual(["cat"]);
  });
});
