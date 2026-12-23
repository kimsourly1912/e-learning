<script setup lang="ts">
import theme from "#build/ui/prose/code-group";
import { NodeViewContent, NodeViewWrapper, nodeViewProps } from "@tiptap/vue-3";
import { problemsOf } from "~/features/documents/editor/block-problems";
import BlockBar from "./BlockBar.vue";
import BlockFrame from "./BlockFrame.vue";
import { useCursorInside } from "./use-cursor-inside";
import { useShownTab } from "./use-shown-tab";

// `::code-group` (M25): the lesson page's file tabs, one code block shown at a time. A tab's name is its block's file
// name, set in that block's settings. The bar adds a block and removes the shown one (not the last).

const props = defineProps(nodeViewProps);

const problems = computed(() => problemsOf(props.decorations));
const inside = useCursorInside(props);
const { shown, broken, show, add, removeShown } = useShownTab(props);

const names = computed(() => props.node.children.map((block, index) => String(block.attrs.filename || index)));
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
        data-testid="code-group-block"
      >
        <BlockBar
          node="codeGroup"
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
              label="Add code"
              data-testid="add-code"
              @click="add({ type: 'codeBlock' })"
            />
            <UButton
              color="neutral"
              variant="ghost"
              size="xs"
              icon="i-lucide-trash-2"
              label="Remove code"
              :disabled="node.childCount <= 1"
              data-testid="remove-code"
              @click="removeShown"
            />
          </template>
        </BlockBar>

        <div
          :class="theme.slots.list"
          contenteditable="false"
          data-testid="tab-strip"
        >
          <UButton
            v-for="(name, index) in names"
            :key="index"
            color="neutral"
            variant="ghost"
            size="md"
            :class="index === shown ? 'bg-elevated' : ''"
            :icon="broken[index] ? 'i-lucide-circle-alert' : undefined"
            :label="name"
            :aria-pressed="index === shown"
            data-testid="code-tab"
            @click="show(index)"
          />
        </div>
        <NodeViewContent />
      </div>
    </BlockFrame>
  </NodeViewWrapper>
</template>
