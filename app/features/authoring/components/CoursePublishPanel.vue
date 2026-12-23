<script setup lang="ts">
import type { CourseView } from "#shared/contracts/course";
import type { PublishProblem } from "#shared/courses";
import { listPublishChecks } from "~/features/authoring/utils/course-editor";
import { publishCheckDoneMessage, publishProblemMessage, TAKEN_DOWN_PUBLISH } from "~/features/authoring/utils/messages";

// The publish checklist and "Review & publish". The page shows it where it fits: the aside (wide screen) or the settings
// dialog. A missing item is a button that takes the author to where it is fixed.

const props = defineProps<{
  course: CourseView;
  hasUnsavedChanges: boolean;
  /** The cover is being uploaded or removed. */
  uploading: boolean;
  publishing: boolean;
}>();
const emit = defineEmits<{ fix: [problem: PublishProblem]; review: [] }>();

const checks = computed(() => listPublishChecks(props.course));
const doneCount = computed(() => checks.value.filter((check) => check.done).length);
</script>

<template>
  <div class="mb-3 flex items-baseline justify-between gap-2">
    <h2 class="text-base font-semibold">
      Publishing
    </h2>
    <p
      class="text-xs text-muted tabular-nums"
    >
      {{ doneCount }} of {{ checks.length }} done
    </p>
  </div>
  <ul
    class="mb-4 grid gap-2 text-sm"
    data-testid="publish-checks"
  >
    <li
      v-for="check in checks"
      :key="check.problem"
      class="flex gap-2"
    >
      <UIcon
        :name="check.done ? 'i-lucide-circle-check' : 'i-lucide-circle-alert'"
        class="mt-0.5 size-4 shrink-0"
        :class="check.done ? 'text-success' : 'text-warning'"
      />
      <span
        v-if="check.done"
        class="text-muted"
      >{{ publishCheckDoneMessage(check.problem) }}</span>
      <UButton
        v-else
        variant="link"
        color="neutral"
        size="sm"
        trailing-icon="i-lucide-arrow-right"
        class="w-full justify-between gap-2 p-0 text-left font-normal text-default"
        @click="emit('fix', check.problem)"
      >
        {{ publishProblemMessage(check.problem) }}
      </UButton>
    </li>
  </ul>
  <p
    v-if="props.course.takenDown"
    class="mb-4 text-sm text-error"
    role="status"
    data-testid="publish-taken-down"
  >
    {{ TAKEN_DOWN_PUBLISH }}
  </p>
  <p
    v-else-if="props.hasUnsavedChanges"
    class="mb-4 text-sm text-warning"
    role="status"
  >
    Save or discard your open edits before reviewing this course.
  </p>
  <p
    v-else-if="props.course.publishProblems.length === 0"
    class="mb-4 text-sm text-muted"
  >
    Ready for review.
  </p>
  <div>
    <UButton
      icon="i-lucide-list-checks"
      class="w-full justify-center"
      :loading="props.publishing"
      :disabled="!!props.course.takenDown || props.hasUnsavedChanges || props.uploading || props.course.publishProblems.length > 0"
      @click="emit('review')"
    >
      Review &amp; publish
    </UButton>
  </div>
</template>
