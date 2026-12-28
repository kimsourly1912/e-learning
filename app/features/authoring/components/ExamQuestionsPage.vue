<script setup lang="ts">
import ExamQuestionPool from "./ExamQuestionPool.vue";
import { useCourseUpdateGate } from "~/features/authoring/composables/useCourseUpdateGate";

const route = useRoute();
const courseId = computed(() => String(route.params.id));

// A course that has left draft is edited through its update (M23): the exam questions open only while it has one.
// The course page alone has the update's banner, with Review and Discard.
const gate = useCourseUpdateGate(String(route.params.id));
onMounted(gate.load);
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
        :title="gate.archived.value ? `This course is archived, so its exam questions can't be edited` : `This course is ${gate.status.value}, so its exam questions can't be edited directly`"
        :description="gate.archived.value ? 'Restore it on the course page first.' : 'Start an update on the course page, then open the exam questions from there.'"
        orientation="horizontal"
        :ui="{ icon: 'self-start' }"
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
    <ExamQuestionPool
      v-else-if="gate.settled.value"
      :key="courseId"
      :course-id="courseId"
    />
  </div>
</template>
