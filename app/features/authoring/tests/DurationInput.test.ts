import { mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import { defineComponent, h, reactive } from "vue";
import { UForm } from "#components";
import DurationInput from "~/features/authoring/components/DurationInput.vue";
import { lessonFormSchema } from "~/features/authoring/schemas/form-schemas";
import type { DOMWrapper } from "@vue/test-utils";

function boxes(wrapper: Awaited<ReturnType<typeof mountSuspended>>) {
  return wrapper.findAll("input").map((input: DOMWrapper<HTMLInputElement>) => input.element.value);
}

describe("DurationInput", () => {
  it("splits the total into hours, minutes and seconds, each box with its own label", async () => {
    const wrapper = await mountSuspended(DurationInput, { props: { modelValue: 5001, legend: "Video length" } });
    expect(boxes(wrapper)).toEqual(["1", "23", "21"]);
    const labels = wrapper.findAll("label");
    expect(labels.map((label) => label.text())).toEqual(["Hours", "Minutes", "Seconds"]);
    const ids = wrapper.findAll("input").map((input) => input.attributes("id"));
    expect(new Set(ids).size).toBe(3);
    expect(labels.map((label) => label.attributes("for"))).toEqual(ids);
  });

  it("changes only the part that was typed in", async () => {
    const wrapper = await mountSuspended(DurationInput, { props: { modelValue: 5001, legend: "Video length" } });
    const minutes = wrapper.findAll("input")[1]!;
    await minutes.setValue("2");
    await minutes.trigger("blur");
    expect(wrapper.emitted("update:modelValue")?.at(-1)).toEqual([3600 + 120 + 21]);
  });

  it("shows the length message once, under the group", async () => {
    const Host = defineComponent({
      setup() {
        const state = reactive({ title: "Intro", videoLink: "", durationSeconds: 0 });
        return () => h(UForm, { schema: lessonFormSchema("document"), state }, () => [
          h(DurationInput, { "modelValue": state.durationSeconds, "onUpdate:modelValue": (value: number) => state.durationSeconds = value, "legend": "Estimated time" }),
        ]);
      },
    });
    const wrapper = await mountSuspended(Host);
    await wrapper.get("form").trigger("submit");
    await flushPromises();
    expect(wrapper.text().match(/A lesson lasts at least 1 second/g)).toHaveLength(1);
  });
});
