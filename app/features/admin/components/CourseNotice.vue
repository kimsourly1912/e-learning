<script setup lang="ts">
import type { AdminCourseItem } from "#shared/contracts/admin";
import { formatDay } from "~/utils/day";

// Why learners can't open a course that was taken down or is hidden. Nothing for the others.

defineProps<{ course: AdminCourseItem }>();
</script>

<template>
  <div
    v-if="course.takenDown"
    class="border-l-2 border-error pl-3 text-sm"
  >
    <p class="text-xs text-muted">
      Taken down on {{ formatDay(course.takenDown.at) }}
    </p>
    <p
      class="mt-0.5 whitespace-pre-line wrap-anywhere"
      data-testid="takedown-reason"
    >
      {{ course.takenDown.reason }}
    </p>
  </div>
  <p
    v-else-if="course.state === 'hidden'"
    class="border-l-2 border-warning pl-3 text-sm text-muted"
  >
    Its author is suspended or revoked.
  </p>
</template>
