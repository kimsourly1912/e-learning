<script setup lang="ts">
import type { CourseSummaryView } from "#shared/contracts/course";
import { courseHref } from "#shared/utils/lesson-pages";
import { courseState } from "~/features/authoring/utils/course-list";
import { formatDay } from "~/utils/day";

// One course on the author's Courses page. The whole card opens the editor.

const props = defineProps<{
  course: CourseSummaryView;
  /** Undefined while it loads, null when it couldn't be read. */
  learners: number | null | undefined;
}>();

const state = computed(() => courseState(props.course));
</script>

<template>
  <li
    class="relative flex min-h-44 flex-col border border-default bg-default p-4 transition-colors hover:border-accented hover:bg-elevated/50"
    data-testid="author-course"
  >
    <div class="flex flex-wrap items-center gap-2">
      <UBadge
        v-if="state === 'takenDown'"
        color="error"
        variant="subtle"
        data-testid="course-taken-down"
      >
        Taken down
      </UBadge>
      <UBadge
        v-else-if="state === 'archived'"
        color="neutral"
        variant="subtle"
      >
        archived
      </UBadge>
      <CourseStatusBadge
        v-else
        :status="state"
      />
      <UBadge
        v-if="course.hasUpdate"
        variant="subtle"
        color="info"
        data-testid="course-has-update"
      >
        Update in progress
      </UBadge>
    </div>
    <h2 class="mt-3 text-base font-semibold wrap-anywhere">
      <!-- The link's after: box covers the card. -->
      <NuxtLink
        :to="`/author/courses/${course.id}`"
        class="after:absolute after:inset-0 hover:underline"
      >
        {{ course.title }}
      </NuxtLink>
    </h2>
    <p class="mt-0.5 text-sm text-muted tabular-nums">
      Edited {{ formatDay(course.updatedAt) }}
    </p>
    <!-- At the bottom of the tallest card in the row. -->
    <div class="mt-auto pt-4">
      <div class="flex h-8 items-center justify-between gap-3 text-sm text-muted">
        <p v-if="state === 'draft'">
          Only you can see it
        </p>
        <p
          v-else-if="learners !== null"
          class="flex items-baseline gap-1.5"
          data-testid="course-learners"
        >
          <USkeleton
            v-if="learners === undefined"
            class="h-6 w-20 motion-reduce:animate-none"
          />
          <template v-else>
            <span
              class="text-2xl font-semibold tabular-nums"
              :class="learners > 0 ? 'text-highlighted' : ''"
            >{{ learners }}</span>
            {{ learners === 1 ? "learner" : "learners" }}
          </template>
        </p>
        <!-- Above the card's own link. -->
        <UButton
          v-if="state === 'published'"
          :to="courseHref(course.id)"
          target="_blank"
          color="neutral"
          variant="link"
          size="xs"
          class="relative z-10 ms-auto -me-2"
          trailing-icon="i-lucide-external-link"
          label="View page"
          :aria-label="`View the page of “${course.title}” in a new tab`"
          data-testid="course-view-page"
        />
      </div>
    </div>
  </li>
</template>
