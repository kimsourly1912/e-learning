<script setup lang="ts">
import type { AdminCourseItem } from "#shared/contracts/admin";
import CourseMenu from "./CourseMenu.vue";
import CourseNotice from "./CourseNotice.vue";
import OpenCourseLink from "./OpenCourseLink.vue";

// One course in the card view of the admin's Courses page. A course learners can't open says why.

defineProps<{ course: AdminCourseItem }>();
const emit = defineEmits<{ takeDown: []; restore: [] }>();
</script>

<template>
  <li
    class="flex min-h-44 flex-col border border-default bg-default p-4 transition-colors hover:border-accented hover:bg-elevated/50"
    data-testid="course-row"
  >
    <div class="flex items-center justify-between gap-2">
      <CourseStatusBadge :status="course.state" />
      <CourseMenu
        class="-me-2 shrink-0"
        :course="course"
        @take-down="emit('takeDown')"
      />
    </div>
    <h2 class="mt-2 text-base font-semibold wrap-anywhere">
      {{ course.title }}
    </h2>
    <p class="mt-0.5 text-sm text-muted wrap-anywhere">
      By
      <NuxtLink
        :to="`/admin/users/${course.ownerId}`"
        class="hover:text-highlighted hover:underline"
        data-testid="course-owner"
      >{{ course.ownerName ?? "No public name" }}</NuxtLink>
    </p>
    <CourseNotice
      class="mt-3"
      :course="course"
    />
    <!-- At the bottom of the tallest card in the row. -->
    <div class="mt-auto pt-4">
      <div class="flex h-8 items-center justify-between gap-3">
        <p class="flex items-baseline gap-1.5 text-sm text-muted">
          <span
            class="text-2xl font-semibold tabular-nums"
            :class="course.learners > 0 ? 'text-highlighted' : ''"
          >{{ course.learners }}</span>
          {{ course.learners === 1 ? "learner" : "learners" }}
        </p>
        <OpenCourseLink
          v-if="course.state === 'published'"
          :course-id="course.id"
          :title="course.title"
        />
        <UButton
          v-else-if="course.takenDown"
          size="sm"
          color="neutral"
          variant="outline"
          label="Restore"
          :aria-label="`Restore “${course.title}”`"
          data-testid="course-restore"
          @click="emit('restore')"
        />
      </div>
    </div>
  </li>
</template>
