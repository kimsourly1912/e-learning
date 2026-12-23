<script setup lang="ts">
import type { CourseView } from "#shared/contracts/course";
import { courseHref } from "#shared/utils/lesson-pages";
import { outlineLine } from "~/features/authoring/utils/course-editor";
import { TAKEN_DOWN_PUBLISH } from "~/features/authoring/utils/messages";

// The last look before Publish. It can't be closed while the course is being published.

const open = defineModel<boolean>("open", { required: true });
const props = defineProps<{
  course: CourseView;
  hasUnsavedChanges: boolean;
  /** The cover is being uploaded or removed. */
  uploading: boolean;
  publishing: boolean;
}>();
const emit = defineEmits<{ publish: [] }>();
</script>

<template>
  <UModal
    v-model:open="open"
    title="Review course before publishing"
    :description="props.course.status === 'draft' ? 'Publishing adds the course to the catalog and makes its address work.' : 'Publishing adds the course back to the catalog.'"
    :dismissible="!props.publishing"
    :close="!props.publishing"
  >
    <template #body>
      <div class="space-y-3">
        <div>
          <p class="font-semibold">{{ props.course.title }}</p>
          <p class="break-all text-sm text-muted">{{ courseHref(props.course.id) }}</p>
        </div>
        <ul class="space-y-2 text-sm">
          <li>{{ outlineLine(props.course) }}</li>
          <li v-if="props.course.examEnabled">{{ props.course.examQuestionsPerTry }} questions per exam try</li>
          <li v-else>No final exam: learners get the certificate by finishing every lesson</li>
          <li>{{ props.course.coverUrl ? 'Cover image added' : 'No cover image' }}</li>
        </ul>
        <UAlert
          v-if="props.course.takenDown"
          color="error"
          variant="subtle"
          :title="TAKEN_DOWN_PUBLISH"
        />
        <UAlert
          v-if="props.course.publishProblems.length > 0"
          color="warning"
          variant="subtle"
          title="The course needs changes before it can be published."
          description="Go back to see the publishing checklist."
        />
      </div>
    </template>
    <template #footer>
      <UButton color="neutral" variant="outline" :disabled="props.publishing" @click="open = false">
        Keep editing
      </UButton>
      <UButton
        :loading="props.publishing"
        :disabled="!!props.course.takenDown || props.hasUnsavedChanges || props.uploading || props.course.publishProblems.length > 0"
        @click="emit('publish')"
      >
        {{ props.course.status === 'draft' ? 'Publish course' : 'Publish again' }}
      </UButton>
    </template>
  </UModal>
</template>
