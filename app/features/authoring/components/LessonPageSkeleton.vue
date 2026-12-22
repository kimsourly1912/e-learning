<script setup lang="ts">
import LessonBodySkeleton from "./LessonBodySkeleton.vue";

// The lesson page while it loads, in the shape of the page to come. The page is opened by a full load, so nothing is
// known about the lesson yet: a document, the usual one, with its editor and settings column.

defineProps<{ /** The settings show as a column next to the text. */ settings: boolean }>();
</script>

<template>
  <LoadingSkeleton label="Loading the lesson">
    <div
      class="grid gap-6"
      :class="settings ? 'lg:grid-cols-[minmax(0,1fr)_20rem]' : undefined"
    >
      <LessonBodySkeleton class="min-w-0" />
      <div
        v-if="settings"
        class="space-y-4"
      >
        <SkeletonPanel
          :fields="4"
          :button="false"
        />
        <SkeletonPanel
          :fields="0"
          description
        />
      </div>
    </div>
  </LoadingSkeleton>
</template>
