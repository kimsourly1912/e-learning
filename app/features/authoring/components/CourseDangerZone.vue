<script setup lang="ts">
import type { CourseView } from "#shared/contracts/course";

// Archive and Delete permanently (decision 0086). When the course can't be deleted it says why, and Archive stays there
// to use instead. The page asks before either.

const props = defineProps<{
  course: CourseView;
  /** Why the course can't be deleted now, or null. */
  cannotDelete: string | null;
  /** Why both have to wait (unsaved edits, a cover on its way), or undefined. */
  busyReason?: string;
  archiving: boolean;
}>();
const emit = defineEmits<{ archive: []; delete: [] }>();
</script>

<template>
  <div
    class="space-y-5"
    data-testid="course-danger-zone"
  >
    <section v-if="!props.course.archivedAt">
      <h2 class="text-base font-semibold">
        Archive
      </h2>
      <p class="mt-1 text-sm text-muted">
        Moves the course out of your list and makes it read-only. You can restore it.
      </p>
      <UButton
        class="mt-3"
        color="neutral"
        variant="outline"
        icon="i-lucide-archive"
        label="Archive"
        :loading="props.archiving"
        :disabled="!!props.busyReason"
        data-testid="course-archive"
        @click="emit('archive')"
      />
    </section>
    <section>
      <h2 class="text-base font-semibold">
        Delete permanently
      </h2>
      <p
        class="mt-1 text-sm text-muted"
        data-testid="course-delete-info"
      >
        {{ props.cannotDelete ?? "The course goes for good, with its sections, lessons and questions." }}
      </p>
      <UButton
        v-if="props.cannotDelete === null"
        class="mt-3"
        color="error"
        variant="outline"
        icon="i-lucide-trash-2"
        label="Delete permanently"
        :disabled="!!props.busyReason"
        data-testid="course-delete"
        @click="emit('delete')"
      />
    </section>
    <p
      v-if="props.busyReason"
      class="text-sm text-warning"
      role="status"
    >
      {{ props.busyReason }}
    </p>
  </div>
</template>
