<script setup lang="ts">
import { MarkdownDocument } from "@comark/vue";
import type { DocumentTree } from "#shared/documents";
import { AUTHOR_VIEW, EMBEDS_ALLOWED } from "~/features/documents/utils/embeds";
import { DOCUMENT_COMPONENTS } from "~/features/documents/utils/prose-components";
import { safeTree } from "~/features/documents/utils/tree";

// A document lesson's text: the render tree the server built from the author's Markdown (decision 0046), drawn with
// Nuxt UI's prose components. The tree is only data: text is drawn as text (nothing here uses v-html), elements and
// their props come from the server's allowlist, and a tag the page doesn't draw is left out (safeTree).
// Comark's renderer is async, so it sits in its own Suspense.

const props = withDefaults(defineProps<{
  tree: DocumentTree;
  /** Video blocks may load their player (the lesson player). False in the author's page, whose CSP has no frames. */
  embeds?: boolean;
  /** The author's editor preview: shows notes for the author (a diagram that can't be drawn). */
  authorView?: boolean;
}>(), { embeds: true, authorView: false });

provide(EMBEDS_ALLOWED, props.embeds);
provide(AUTHOR_VIEW, props.authorView);
const safe = computed(() => safeTree(props.tree));
</script>

<template>
  <div
    class="max-w-none text-base"
    data-testid="lesson-document"
  >
    <Suspense>
      <MarkdownDocument
        :value="safe"
        :components="DOCUMENT_COMPONENTS"
      />
    </Suspense>
  </div>
</template>
