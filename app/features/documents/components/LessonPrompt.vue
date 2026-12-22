<script setup lang="ts">
// A `::prompt` block: Nuxt UI's card (description and the Copy button) with the prompt text shown under it, so a
// learner can read a prompt before copying it (owner decision, Dec 16). The same slot feeds Copy and the page.
import { ProsePrompt } from "@nuxt/ui/components/prose";

defineProps<{ description?: string }>();
</script>

<template>
  <div class="my-5">
    <ProsePrompt :description="description" class="mb-0">
      <slot />
    </ProsePrompt>
    <div class="rounded-b-md border border-t-0 border-default bg-elevated px-4 py-3 text-sm text-default">
      <slot />
    </div>
  </div>
</template>
