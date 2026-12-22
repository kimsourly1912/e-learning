<script setup lang="ts">
import { NodeViewContent, NodeViewWrapper, nodeViewProps } from "@tiptap/vue-3";
import { checkField } from "~/features/documents/editor/block-fields";
import { problemsOf } from "~/features/documents/editor/block-problems";
import BlockBar from "./BlockBar.vue";
import BlockFrame from "./BlockFrame.vue";
import { useCursorInside } from "./use-cursor-inside";
import { useShownTab } from "./use-shown-tab";

// `::tabs` (M25): tabs as the learner sees them, one shown at a time, each label edited on its tab. The bar adds a tab
// and removes the shown one (not the last).

const props = defineProps(nodeViewProps);

const problems = computed(() => problemsOf(props.decorations));
const inside = useCursorInside(props);
const { shown, broken, childPos, show, add, removeShown } = useShownTab(props);

const labels = computed(() => props.node.children.map((tab) => String(tab.attrs.label ?? "")));
/** The catalog's rule for the shown tab's label. */
const labelError = computed(() => checkField({ node: "tabsItem", key: "label", value: labels.value[shown.value] || null }));

function rename(options: { index: number; label: string }) {
  const { index, label } = options;
  const pos = childPos(index);
  if (pos === undefined) return;
  props.editor.commands.command(({ tr }) => {
    tr.setNodeAttribute(pos, "label", label === "" ? null : label);
    return true;
  });
}
</script>

<template>
  <NodeViewWrapper>
    <BlockFrame
      class="my-5"
      :problems="problems"
      :selected="selected"
    >
      <div
        class="group/block relative"
        data-testid="tabs-block"
      >
        <BlockBar
          node="tabs"
          :attrs="node.attrs"
          :shown="selected || inside"
          above
        >
          <template #actions>
            <UButton
              color="neutral"
              variant="ghost"
              size="xs"
              icon="i-lucide-plus"
              label="Add tab"
              data-testid="add-tab"
              @click="add({ type: 'tabsItem', content: [{ type: 'paragraph' }] })"
            />
            <UButton
              color="neutral"
              variant="ghost"
              size="xs"
              icon="i-lucide-trash-2"
              label="Remove tab"
              :disabled="node.childCount <= 1"
              data-testid="remove-tab"
              @click="removeShown"
            />
          </template>
        </BlockBar>

        <div
          class="flex flex-wrap items-end gap-1 border-b border-default"
          contenteditable="false"
          data-testid="tab-strip"
        >
          <span
            v-for="(label, index) in labels"
            :key="index"
            class="-mb-px flex items-center gap-1 border-b-2 px-2"
            :class="index === shown ? 'border-primary text-highlighted' : 'border-transparent text-muted'"
            data-testid="tab"
            :data-shown="index === shown"
          >
            <UInput
              variant="none"
              size="sm"
              :model-value="label"
              :ui="{ base: 'px-0 text-sm md:text-sm font-medium field-sizing-content min-w-8' }"
              maxlength="40"
              placeholder="Tab label"
              :aria-label="`Label of tab ${index + 1}`"
              data-testid="tab-label"
              @focus="show(index)"
              @keydown.enter.prevent
              @update:model-value="rename({ index, label: String($event) })"
            />
            <UIcon
              v-if="broken[index]"
              name="i-lucide-circle-alert"
              class="size-4 text-error"
              aria-label="This tab has a problem"
              data-testid="tab-problem"
            />
          </span>
        </div>
        <p
          v-if="labelError"
          class="mt-1 text-xs text-error"
          contenteditable="false"
          data-testid="tab-error"
        >
          Tab {{ shown + 1 }} label: {{ labelError }}
        </p>

        <NodeViewContent class="pt-3" />
      </div>
    </BlockFrame>
  </NodeViewWrapper>
</template>
