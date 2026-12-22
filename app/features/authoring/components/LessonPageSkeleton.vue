<script setup lang="ts">
import type { LessonLinkState } from "~/features/authoring/utils/lesson-link";
import LessonBodySkeleton from "./LessonBodySkeleton.vue";

// The lesson page while it loads, in the shape of the page to come: for a document, the editor and the settings
// column. What isn't known yet (the lesson's type, whether the course has an update) comes from the link the
// author followed; opened any other way, a document with no update is assumed.

const props = defineProps<{ hint: LessonLinkState; /** The settings show as a column next to the text. */ settings: boolean }>();

const isDocument = computed(() => (props.hint.lessonType ?? "document") === "document");
</script>

<template>
  <LoadingSkeleton
    label="Loading the lesson"
    :class="isDocument ? undefined : 'mx-auto max-w-4xl'"
  >
    <!-- The update banner: its text, then its two buttons (under the text on a narrow screen). -->
    <div
      v-if="hint.courseUpdate"
      class="mb-6 flex flex-wrap items-center gap-2.5 border border-default p-4"
    >
      <div class="min-w-0 flex-1 basis-48 space-y-2 sm:basis-80">
        <USkeleton class="h-4 w-40 motion-reduce:animate-none" />
        <USkeleton class="h-4 w-full max-w-lg motion-reduce:animate-none" />
      </div>
      <USkeleton class="h-9 w-40 motion-reduce:animate-none" />
      <USkeleton class="h-9 w-36 motion-reduce:animate-none" />
    </div>
    <div
      v-if="isDocument"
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
    <SkeletonPanel
      v-else
      :fields="3"
      :button="false"
    />
  </LoadingSkeleton>
</template>
