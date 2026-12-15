<script setup lang="ts">
import { formatEstimatedTime } from "#shared/catalog";
import type { CatalogCourseView } from "#shared/contracts/catalog";

// One course in the catalog or on the home page: cover, title, summary, lessons and estimated time (spec
// "Catalog and course pages").

// `percentDone` is the signed-in learner's progress (from the summary); it is only set for a course they started.
const props = defineProps<{
  course: CatalogCourseView;
  percentDone?: number;
  showProgressLabel?: boolean;
}>();

// A course without an uploaded cover gets a pattern made from its slug: same course, same pattern, no image request.
const PATTERNS = [
  "repeating-linear-gradient(45deg, var(--cover-line) 0 1px, transparent 1px 14px)",
  "repeating-linear-gradient(90deg, var(--cover-line) 0 2px, transparent 2px 12px)",
  "repeating-linear-gradient(0deg, var(--cover-line) 0 1px, transparent 1px 16px), repeating-linear-gradient(90deg, var(--cover-line) 0 1px, transparent 1px 16px)",
  "repeating-linear-gradient(-45deg, var(--cover-line) 0 1px, transparent 1px 10px)",
] as const;

const coverPattern = computed(() => {
  let hash = 0;
  for (const char of props.course.slug) hash = (hash * 31 + char.charCodeAt(0)) % 997;
  return PATTERNS[hash % PATTERNS.length];
});
const failedCover = ref<string | null>(null);

function onCoverError(event: Event) {
  if (event.currentTarget instanceof HTMLImageElement) failedCover.value = event.currentTarget.getAttribute("src");
}

const facts = computed(() => {
  const { lessonCount, estimatedSeconds } = props.course;
  if (lessonCount === 0) return "No lessons yet";
  const lessons = lessonCount === 1 ? "1 lesson" : `${lessonCount} lessons`;
  return `${lessons} · ${formatEstimatedTime(estimatedSeconds)}`;
});
</script>

<template>
  <NuxtLink
    :to="`/courses/${course.slug}`"
    class="group block overflow-hidden border border-default bg-default transition hover:border-accented"
    data-testid="course-card"
  >
    <div class="relative">
      <img
        v-if="course.coverUrl && course.coverUrl !== failedCover"
        :src="course.coverUrl"
        alt=""
        class="aspect-video w-full object-cover"
        loading="lazy"
        @error="onCoverError"
      >
      <div
        v-else
        class="flex aspect-video w-full items-center justify-center border-b border-default bg-elevated text-muted [--cover-line:var(--ui-border-muted)]"
        :style="{ backgroundImage: coverPattern }"
        data-testid="course-cover-pattern"
      >
        <UIcon
          name="i-lucide-graduation-cap"
          class="size-10"
        />
      </div>
      <!-- Keep lesson progress on the cover so it can arrive after the page loads without moving the card. -->
      <span
        v-if="showProgressLabel && percentDone !== undefined"
        class="absolute bottom-2 left-2 bg-default px-2 py-1 text-xs font-medium text-default"
      >
        {{ percentDone }}% of lessons done
      </span>
      <UProgress
        v-if="percentDone !== undefined"
        :model-value="percentDone"
        color="secondary"
        size="xs"
        aria-label="Course progress"
        class="absolute inset-x-0 bottom-0"
        data-testid="course-progress"
      />
    </div>
    <div class="space-y-2 p-4">
      <p class="text-2xs font-medium uppercase tracking-label text-muted">
        {{ course.category.name }}
      </p>
      <h3 class="text-base font-semibold">
        {{ course.title }}
      </h3>
      <p
        v-if="course.summary"
        class="line-clamp-3 text-sm text-muted"
      >
        {{ course.summary }}
      </p>
      <p class="text-sm text-dimmed">
        {{ facts }}
      </p>
    </div>
  </NuxtLink>
</template>
