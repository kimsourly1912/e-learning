<script setup lang="ts">
import { NodeViewWrapper, nodeViewProps } from "@tiptap/vue-3";
import { parseVideoLink } from "#shared/courses";
import { VIDEO_ID_PATTERNS } from "#shared/documents/blocks";
import { problemsOf } from "~/features/documents/editor/block-problems";
import type { PropChange } from "~/features/documents/editor/block-fields";
import BlockBar from "./BlockBar.vue";
import BlockFrame from "./BlockFrame.vue";

// `::video-embed` (M25, decision 0065): YouTube's thumbnail, so the author sees which video it is, with the title under
// it. No player (the author's page has no frames). Vimeo, an id YouTube wouldn't use and a thumbnail that doesn't load
// show a play box instead. Provider, id and title are in the bar's settings; pasting a link into the id field sets the
// provider and the id.

const props = defineProps(nodeViewProps);

const problems = computed(() => problemsOf(props.decorations));
const heading = computed(() => String(props.node.attrs.title || `${props.node.attrs.provider === "vimeo" ? "Vimeo" : "YouTube"} video`));
const videoId = computed(() => String(props.node.attrs.id ?? ""));
const settingsOpen = ref(false);

/** Only a checked YouTube id goes into the address. */
const thumbnail = computed(() =>
  props.node.attrs.provider === "youtube" && VIDEO_ID_PATTERNS.youtube.test(videoId.value)
    ? `https://i.ytimg.com/vi/${videoId.value}/hqdefault.jpg`
    : null,
);
const failed = ref(false);
watch(thumbnail, () => {
  failed.value = false;
});

function update(change: PropChange) {
  const { key, value } = change;
  const link = key === "id" && typeof value === "string" ? parseVideoLink(value) : null;
  props.updateAttributes(link ? { provider: link.source, id: link.ref } : { [key]: value });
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
        data-testid="video-block"
      >
        <BlockBar
          v-model:open="settingsOpen"
          node="videoEmbed"
          :attrs="node.attrs"
          :shown="selected"
          @update="update"
        >
          <template #settings-note>
            <p class="mt-2 text-xs text-muted">
              Paste a YouTube or Vimeo link in Video id and the provider and id are filled in.
            </p>
          </template>
        </BlockBar>

        <div contenteditable="false">
          <template v-if="thumbnail && !failed">
            <div class="relative aspect-video border border-default bg-muted">
              <!-- 4:3 with bars above and below; cover cuts them off. -->
              <img
                :src="thumbnail"
                alt=""
                referrerpolicy="no-referrer"
                class="size-full object-cover"
                data-testid="video-thumbnail"
                @error="failed = true"
              >
              <span class="absolute inset-0 flex items-center justify-center">
                <span class="flex border border-default bg-default p-2">
                  <UIcon
                    name="i-lucide-play"
                    class="size-6"
                  />
                </span>
              </span>
            </div>
            <p
              class="mt-2 text-sm text-muted"
              data-testid="video-title"
            >
              {{ heading }}
            </p>
          </template>
          <div
            v-else
            class="flex aspect-video flex-col items-center justify-center gap-2 border border-default bg-muted p-4 text-sm text-muted"
            data-testid="video-preview"
          >
            <UIcon
              name="i-lucide-circle-play"
              class="size-8"
            />
            <span>{{ heading }}</span>
            <UButton
              v-if="videoId === ''"
              color="neutral"
              variant="outline"
              size="sm"
              label="Add a video link"
              data-testid="video-add-link"
              @click="settingsOpen = true"
            />
          </div>
        </div>
      </div>
    </BlockFrame>
  </NodeViewWrapper>
</template>
