<script setup lang="ts">
import type { MeCourseProgress } from "#shared/contracts/me";

// The progress panel in the course page's aside: lessons done and the final exam's state, or for a course with the
// exam off (M21) the certificate's state. The server worked out both; the page only shows them.

defineProps<{ progress: MeCourseProgress }>();

const EXAM_LABELS = {
  locked: "Locked",
  ready: "Ready",
  waiting: "Waiting",
  open: "In progress",
  passed: "Passed",
} as const;

const CERTIFICATE_LABELS = {
  locked: "Locked",
  needs_name: "Needs your name",
  verify_email: "Verify your email",
  ready: "Ready",
  issued: "Earned",
} as const;
</script>

<template>
  <div
    class="mt-4 border-t border-default pt-4"
    data-testid="course-progress-panel"
  >
    <p
      class="text-sm font-medium tabular-nums"
      data-testid="course-progress-count"
    >
      {{ progress.completedCount }} of {{ progress.lessonCount }} {{ progress.lessonCount === 1 ? "lesson" : "lessons" }} done
    </p>
    <UProgress
      :model-value="progress.percentDone"
      color="secondary"
      size="sm"
      class="mt-2"
      aria-label="Lessons done"
    />
    <p
      v-if="progress.certificate"
      class="mt-3 flex justify-between text-sm"
    >
      <span class="text-muted">Certificate</span>
      <span
        class="font-medium"
        data-testid="course-progress-certificate"
        :data-state="progress.certificate.state"
      >{{ CERTIFICATE_LABELS[progress.certificate.state] }}</span>
    </p>
    <p
      v-if="progress.examStatus"
      class="mt-3 flex justify-between text-sm"
    >
      <span class="text-muted">Final exam</span>
      <span
        class="font-medium"
        data-testid="course-progress-exam"
        :data-status="progress.examStatus"
      >{{ EXAM_LABELS[progress.examStatus] }}</span>
    </p>
  </div>
</template>
