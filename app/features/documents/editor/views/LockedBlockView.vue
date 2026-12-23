<script setup lang="ts">
import { NodeViewWrapper, nodeViewProps } from "@tiptap/vue-3";
import { problemsOf } from "~/features/documents/editor/block-problems";
import BlockFrame from "./BlockFrame.vue";

// A block the visual editor can't edit (decision 0053): written in a way the editor would change, or that it can't
// show. It is kept exactly and saved as it is. The author sees its text (no Markdown), can move or delete it with the
// block handle, and can't change it here. Learners see it as before.

const props = defineProps(nodeViewProps);
const problems = computed(() => problemsOf(props.decorations));

/** The block's words, without the Markdown around them. */
function textOf(node: unknown): string {
  if (typeof node === "string") return node;
  if (!Array.isArray(node)) return "";
  return node.slice(2).map(textOf).join(" ");
}

const text = computed(() => ((props.node.attrs.nodes ?? []) as unknown[]).map(textOf).join(" ").replace(/\s+/g, " ").trim());
</script>

<template>
  <NodeViewWrapper data-testid="locked-block">
    <BlockFrame
      class="my-3"
      :problems="problems"
      :selected="selected"
    >
      <div
        class="border border-default bg-default"
        contenteditable="false"
      >
        <div class="flex items-center gap-2 border-b border-default px-3 py-1.5 text-xs text-muted">
          <UIcon
            name="i-lucide-lock"
            class="size-4"
          />
          <span class="font-medium">Can't be edited here</span>
        </div>
        <div class="space-y-1 p-3">
          <p
            v-if="text"
            class="text-sm"
          >
            {{ text }}
          </p>
          <p class="text-xs text-muted">
            This part is kept exactly as it was written, and learners see it as before. You can move or delete it, but not
            change it here.
          </p>
        </div>
      </div>
    </BlockFrame>
  </NodeViewWrapper>
</template>
