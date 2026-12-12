<script setup lang="ts">
import type { LegalText } from "#shared/utils/legal-text";

// The owner's legal text as plain elements (headings, paragraphs, lists): never raw HTML. While the owner has not written
// it, the page says so instead of showing an empty page.

defineProps<{
  title: string;
  text: LegalText;
}>();
</script>

<template>
  <article class="legal-text max-w-3xl">
    <h1 class="text-3xl font-semibold">
      {{ title }}
    </h1>
    <p
      v-if="!text.published"
      class="mt-6 text-muted"
      data-testid="legal-placeholder"
    >
      This page is being written. It will be here before the site opens to everyone.
    </p>
    <div
      v-else
      class="mt-6 space-y-4"
      data-testid="legal-text"
    >
      <template
        v-for="(block, index) in text.blocks"
        :key="index"
      >
        <component
          :is="block.level === 1 ? 'h2' : 'h3'"
          v-if="block.type === 'heading'"
          :class="block.level === 1 ? 'pt-4 text-2xl font-semibold' : 'pt-2 text-xl font-semibold'"
        >
          {{ block.text }}
        </component>
        <p v-else-if="block.type === 'paragraph'">
          {{ block.text }}
        </p>
        <ul
          v-else
          class="list-disc space-y-1 pl-6"
        >
          <li
            v-for="item in block.items"
            :key="item"
          >
            {{ item }}
          </li>
        </ul>
      </template>
    </div>
  </article>
</template>
