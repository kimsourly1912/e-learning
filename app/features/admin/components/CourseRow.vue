<script setup lang="ts">
import type { AdminCourseItem } from "#shared/contracts/admin";
import CourseMenu from "./CourseMenu.vue";
import CourseNotice from "./CourseNotice.vue";
import OpenCourseLink from "./OpenCourseLink.vue";

// One course in the list view of the admin's Courses page: CourseTile's facts and actions on less room.

defineProps<{ course: AdminCourseItem }>();
const emit = defineEmits<{ takeDown: []; restore: [] }>();
</script>

<template>
  <li
    class="flex items-start gap-4 px-4 py-3"
    data-testid="course-row"
  >
    <div class="min-w-0 flex-1">
      <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
        <h2 class="min-w-0 text-sm font-semibold wrap-anywhere">
          {{ course.title }}
        </h2>
        <CourseStatusBadge :status="course.state" />
      </div>
      <div class="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted">
        <p class="min-w-0 wrap-anywhere">
          By
          <NuxtLink
            :to="`/admin/users/${course.ownerId}`"
            class="hover:text-highlighted hover:underline"
            data-testid="course-owner"
          >{{ course.ownerName ?? "No public name" }}</NuxtLink>
        </p>
        <p class="tabular-nums">
          {{ course.learners }} {{ course.learners === 1 ? "learner" : "learners" }}
        </p>
        <OpenCourseLink
          v-if="course.state === 'published'"
          :course-id="course.id"
          :title="course.title"
        />
      </div>
      <CourseNotice
        class="mt-2"
        :course="course"
      />
    </div>
    <div class="flex shrink-0 items-center gap-1">
      <UButton
        v-if="course.takenDown"
        size="sm"
        color="neutral"
        variant="outline"
        label="Restore"
        :aria-label="`Restore “${course.title}”`"
        data-testid="course-restore"
        @click="emit('restore')"
      />
      <CourseMenu
        :course="course"
        @take-down="emit('takeDown')"
      />
    </div>
  </li>
</template>
