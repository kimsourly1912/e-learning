<script setup lang="ts">
import { formatEstimatedTime } from "#shared/catalog";
import type { CatalogCourseView } from "#shared/contracts/catalog";

// One course in the catalog or on the home page: cover, title, summary, lessons and estimated time (spec
// "Catalog and course pages").

const props = defineProps<{ course: CatalogCourseView }>();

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
    class="group block overflow-hidden rounded-lg border border-default bg-default transition hover:border-primary"
    data-testid="course-card"
  >
    <img
      v-if="course.coverUrl"
      :src="course.coverUrl"
      alt=""
      class="aspect-video w-full object-cover"
      loading="lazy"
    >
    <div
      v-else
      class="flex aspect-video w-full items-center justify-center bg-elevated text-muted"
    >
      <UIcon
        name="i-lucide-graduation-cap"
        class="size-10"
      />
    </div>
    <div class="space-y-2 p-4">
      <p class="text-xs font-medium uppercase tracking-wide text-primary">
        {{ course.category.name }}
      </p>
      <h3 class="text-lg font-semibold group-hover:text-primary">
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
