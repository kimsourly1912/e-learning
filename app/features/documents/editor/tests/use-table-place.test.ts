import { mountSuspended } from "@nuxt/test-utils/runtime";
import { expect, it, vi } from "vitest";
import { defineComponent, h, nextTick, useTemplateRef } from "vue";
import { useTablePlace } from "~/features/documents/editor/views/use-table-place";

// After each key the table is measured. Storing the same places again would draw every control again, a menu for each row:
// typing in a table of 100 rows took 1.6 times as long.
it("draws the table's controls again only when something moved", async () => {
  let width = 100;
  const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(() => new DOMRect(0, 0, width, 20));
  const drawn = vi.fn();
  let measure = () => {};
  const editor = { on: () => {}, off: () => {}, state: { selection: { $head: { depth: 0 } } } };
  const host = defineComponent({
    setup() {
      const root = useTemplateRef<HTMLElement>("root");
      const place = useTablePlace({ props: { editor, node: {}, getPos: () => 0 } as never, root });
      measure = place.measure;
      return () => {
        drawn(place.shown.value.size, place.columns.value[0]?.size, place.rows.value[0]?.size);
        return h("div", { ref: "root" }, h("table", h("tbody", h("tr", h("td", "a")))));
      };
    },
  });
  const wrapper = await mountSuspended(host);
  await nextTick();
  expect(drawn).toHaveBeenLastCalledWith(100, 100, 20);
  drawn.mockClear();
  measure();
  await nextTick();
  expect(drawn).not.toHaveBeenCalled();
  width = 120;
  measure();
  await nextTick();
  expect(drawn).toHaveBeenLastCalledWith(120, 120, 20);
  wrapper.unmount();
  rect.mockRestore();
});
