<script setup lang="ts">
import ReportCourseDialog from "./ReportCourseDialog.vue";
import { fetchSessionUser } from "~/features/auth";

// "Report this course", for a signed-in learner who doesn't own it: the page decides that and mounts this only then.
// An unverified email gets a line instead of the button. Both are hints: courseReport.create checks every rule.

const props = defineProps<{ courseId: string }>();
const route = useRoute();

/** Null until the session is read: show nothing rather than a button that turns into a line. */
const verified = ref<boolean | null>(null);
const open = ref(false);
// A full load (`external`): /verify-email needs its own CSP, for Turnstile.
const verifyTarget = computed(() => `/verify-email?returnTo=${encodeURIComponent(route.fullPath)}`);

onMounted(async () => {
  const user = await fetchSessionUser();
  // No answer: offer the button, the server refuses an unverified email in words.
  if (user !== null) verified.value = user?.emailVerified !== false;
});
</script>

<template>
  <div
    v-if="verified !== null"
    data-testid="report-course"
  >
    <UButton
      v-if="verified"
      color="neutral"
      variant="ghost"
      size="sm"
      icon="i-lucide-flag"
      label="Report this course"
      data-testid="report-course-open"
      @click="open = true"
    />
    <p
      v-else
      class="text-sm text-muted"
      data-testid="report-course-unverified"
    >
      <NuxtLink
        :to="verifyTarget"
        external
        class="font-medium underline"
      >Verify your email</NuxtLink> to report this course.
    </p>
    <ReportCourseDialog
      v-if="open"
      :course-id="props.courseId"
      @close="open = false"
    />
  </div>
</template>
