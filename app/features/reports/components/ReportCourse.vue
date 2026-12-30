<script setup lang="ts">
import ReportCourseDialog from "./ReportCourseDialog.vue";

// "Report this course", for a signed-in learner who doesn't own it: the page decides that and mounts this only then.
// That is a hint: courseReport.create checks every rule.

const props = defineProps<{ courseId: string }>();
const open = ref(false);
</script>

<template>
  <div data-testid="report-course">
    <UButton
      color="neutral"
      variant="ghost"
      size="sm"
      icon="i-lucide-flag"
      label="Report this course"
      data-testid="report-course-open"
      @click="open = true"
    />
    <ReportCourseDialog
      v-if="open"
      :course-id="props.courseId"
      @close="open = false"
    />
  </div>
</template>
