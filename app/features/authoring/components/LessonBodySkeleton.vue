<script setup lang="ts">
// Stands in for the visual editor while it opens: the same box, toolbar height, padding and least height, with grey
// lines where the text goes. The page shows it while the lesson loads and LessonBodyEditor until the editor is drawn,
// so the box is in one place the whole time. Put it inside a LoadingSkeleton.

const LINES = ["w-full", "w-11/12", "w-2/3"];
</script>

<template>
  <div class="border border-default bg-default">
    <div class="flex items-center gap-1 border-b border-default px-2 py-1">
      <USkeleton class="size-7 motion-reduce:animate-none" />
      <USkeleton class="size-7 motion-reduce:animate-none" />
      <USkeleton class="ml-2 h-7 w-24 motion-reduce:animate-none" />
    </div>
    <div class="min-h-96 space-y-8 px-8 py-6 sm:px-10">
      <div
        v-for="paragraph in 2"
        :key="paragraph"
        class="space-y-3"
      >
        <USkeleton
          v-if="paragraph === 2"
          class="mb-5 h-6 w-1/3 motion-reduce:animate-none"
        />
        <USkeleton
          v-for="line in LINES"
          :key="line"
          class="h-4 motion-reduce:animate-none"
          :class="line"
        />
      </div>
    </div>
  </div>
</template>
