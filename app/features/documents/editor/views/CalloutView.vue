<script setup lang="ts">
import { NodeViewContent, NodeViewWrapper, nodeViewProps } from "@tiptap/vue-3";
import { problemsOf } from "~/features/documents/editor/block-problems";
import BlockFrame from "./BlockFrame.vue";

// note, tip, warning and caution (M17): the same four the lesson page draws, here with the text editable inside.

const props = defineProps(nodeViewProps);

const CALLOUTS = {
  note: { label: "Note", icon: "i-lucide-info", tone: "default" },
  tip: { label: "Tip", icon: "i-lucide-lightbulb", tone: "success" },
  warning: { label: "Warning", icon: "i-lucide-triangle-alert", tone: "warning" },
  caution: { label: "Caution", icon: "i-lucide-octagon-alert", tone: "error" },
} as const;

const callout = computed(() => CALLOUTS[props.node.type.name as keyof typeof CALLOUTS] ?? CALLOUTS.note);
const problems = computed(() => problemsOf(props.decorations));
</script>

<template>
  <NodeViewWrapper>
    <BlockFrame
      :label="callout.label"
      :icon="callout.icon"
      :tone="callout.tone"
      :problems="problems"
      :selected="selected"
    >
      <NodeViewContent />
    </BlockFrame>
  </NodeViewWrapper>
</template>
