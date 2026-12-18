<script setup lang="ts">
import { NodeViewWrapper, nodeViewProps } from "@tiptap/vue-3";
import { parseVideoLink } from "#shared/courses";
import { problemsOf } from "~/features/documents/editor/block-problems";
import type { PropChange } from "~/features/documents/editor/block-fields";
import BlockFrame from "./BlockFrame.vue";
import BlockProps from "./BlockProps.vue";

// `::video-embed` (M17): provider, video id and title as fields, and a label where the player will be (the author's
// page has no player frames, as in the Preview before). Pasting a YouTube or Vimeo link into the id field sets the
// provider and the id, so an author never has to find the id in the address.

const props = defineProps(nodeViewProps);

const problems = computed(() => problemsOf(props.decorations));
const heading = computed(() => String(props.node.attrs.title || `${props.node.attrs.provider === "vimeo" ? "Vimeo" : "YouTube"} video`));

function update(change: PropChange) {
  const { key, value } = change;
  const link = key === "id" && typeof value === "string" ? parseVideoLink(value) : null;
  props.updateAttributes(link ? { provider: link.source, id: link.ref } : { [key]: value });
}
</script>

<template>
  <NodeViewWrapper>
    <BlockFrame
      label="Video"
      icon="i-lucide-circle-play"
      :problems="problems"
      :selected="selected"
    >
      <template #fields>
        <BlockProps
          node="videoEmbed"
          :attrs="node.attrs"
          @update="update"
        />
        <p class="mt-2 text-xs text-muted">
          Paste a YouTube or Vimeo link in Video id and the provider and id are filled in.
        </p>
      </template>
      <p
        class="flex items-center justify-center gap-2 border border-default bg-muted p-6 text-sm text-muted"
        contenteditable="false"
        data-testid="video-preview"
      >
        <UIcon
          name="i-lucide-circle-play"
          class="size-5"
        />
        <span>{{ heading }}</span>
      </p>
    </BlockFrame>
  </NodeViewWrapper>
</template>
