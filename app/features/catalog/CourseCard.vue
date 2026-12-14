<script setup lang="ts">
import { formatEstimatedTime } from "#shared/catalog";
import type { CatalogCourseView } from "#shared/contracts/catalog";

// One course in the catalog or on the home page: cover, title, summary, lessons and estimated time (spec
// "Catalog and course pages").

// `percentDone` is the signed-in learner's progress (from the summary); it is only set for a course they started.
const props = defineProps<{ course: CatalogCourseView; percentDone?: number }>();

// A course without an uploaded cover gets a pattern made from its slug: same course, same pattern, no image request.
const PATTERNS = [
  "repeating-linear-gradient(45deg, #e5e5e5 0 1px, transparent 1px 14px)",
  "repeating-linear-gradient(90deg, #e5e5e5 0 2px, transparent 2px 12px)",
  "repeating-linear-gradient(0deg, #e5e5e5 0 1px, transparent 1px 16px), repeating-linear-gradient(90deg, #e5e5e5 0 1px, transparent 1px 16px)",
  "repeating-linear-gradient(-45deg, #e5e5e5 0 1px, transparent 1px 10px)",
] as const;

const coverPattern = computed(() => {
  let hash = 0;
  for (const char of props.course.slug) hash = (hash * 31 + char.charCodeAt(0)) % 997;
  return PATTERNS[hash % PATTERNS.length];
});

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
    class="group block overflow-hidden border border-default bg-default transition hover:border-neutral-400"
    data-testid="course-card"
  >
    <div class="relative">
    <img
      v-if="course.coverUrl"
      :src="course.coverUrl"
      alt=""
      class="aspect-video w-full object-cover"
      loading="lazy"
    >
    <div
      v-else
      class="flex aspect-video w-full items-center justify-center border-b border-default bg-elevated text-muted"
      :style="{ backgroundImage: coverPattern }"
      data-testid="course-cover-pattern"
    >
      <UIcon
        name="i-lucide-graduation-cap"
        class="size-10"
      />
    </div>
    <!-- On the cover's bottom edge, so a bar that arrives after the page loads moves nothing. -->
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
      <p class="text-[11px] font-medium uppercase tracking-[.08em] text-muted">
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
