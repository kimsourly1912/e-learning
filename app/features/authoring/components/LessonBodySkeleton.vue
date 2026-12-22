<script setup lang="ts">
// Stands in for the visual editor while it opens: the same padding and least height, grey lines where the text goes and
// the toolbar's pill at the bottom. The page shows it while the lesson loads and LessonBodyEditor until the editor is
// drawn, so it is in one place the whole time. Put it inside a LoadingSkeleton.

const LINES = ["w-full", "w-11/12", "w-2/3"];
</script>

<template>
  <div>
    <div class="min-h-96 space-y-8 pt-4 pb-14 sm:ps-16 sm:pe-8">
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
    <div class="-mt-12 mb-3 flex justify-center">
      <USkeleton class="h-9 w-72 max-w-full rounded-full motion-reduce:animate-none" />
    </div>
  </div>
</template>
