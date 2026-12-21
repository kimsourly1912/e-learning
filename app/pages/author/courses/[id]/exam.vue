<script setup lang="ts">
import { CourseUpdateBanner, ExamQuestionPool, useCourseUpdateGate } from "~/features/authoring";
import { useAuthorLeaveGuard } from "~/utils/author-leave";

definePageMeta({ layout: "author", middleware: "signed-in" });
useSeoMeta({ title: "Final exam · E-learning", robots: "noindex" });
const route = useRoute();
const courseId = computed(() => String(route.params.id));

// A course that has left draft is edited through its update (M23): the exam questions open only while it has one, and
// the banner says the edits go into it.
const gate = useCourseUpdateGate(String(route.params.id));
const leaveGuard = useAuthorLeaveGuard();
onMounted(gate.load);

async function leaveToCourse() {
  const leave = async () => navigateTo(`/author/courses/${courseId.value}`);
  await (leaveGuard ? leaveGuard.withoutPrompt(leave) : leave());
}
</script>

<template>
  <div>
    <UContainer
      v-if="gate.needsUpdate.value"
      class="max-w-4xl"
    >
      <UAlert
        color="neutral"
        variant="subtle"
        icon="i-lucide-lock"
        :title="`This course is ${gate.status.value}, so its exam questions can't be edited directly`"
        description="Start an update on the course page, then open the exam questions from there."
        orientation="horizontal"
        data-testid="exam-needs-update"
      >
        <template #actions>
          <UButton
            :to="`/author/courses/${courseId}`"
            icon="i-lucide-arrow-left"
            label="Back to the course"
          />
        </template>
      </UAlert>
    </UContainer>
    <template v-else-if="gate.settled.value">
      <UContainer
        v-if="gate.update.value"
        class="max-w-4xl"
      >
        <CourseUpdateBanner
          :course-id="courseId"
          :version="gate.update.value.version"
          @discarded="leaveToCourse"
          @changed="leaveToCourse"
          @stale="gate.load"
        />
      </UContainer>
      <ExamQuestionPool
        :key="courseId"
        :course-id="courseId"
        @saved="gate.load"
      />
    </template>
  </div>
</template>
