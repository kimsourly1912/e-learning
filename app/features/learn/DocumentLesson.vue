<script setup lang="ts">
import type { DocumentTree } from "#shared/documents";
import { LessonDocument } from "~/features/documents";
import MarkComplete from "./MarkComplete.vue";
import PdfDownloadButton from "./PdfDownloadButton.vue";

// A document lesson in the player: the author's text as the render tree the server built from the saved Markdown
// (decision 0046), the optional PDF, and "Mark as complete" at the end (spec "Document lessons"). The player shows
// documents of courses that aren't published (a learner who started one finishes it here); a published course's
// documents have their own public page (M16).

defineProps<{
  courseSlug: string;
  lessonId: string;
  /** The render tree, or null if the server sent none. */
  document: DocumentTree | null;
  hasPdf: boolean;
  completed: boolean;
  /** The author's preview: nothing is saved. */
  preview: boolean;
}>();

const emit = defineEmits<{ completed: [] }>();
</script>

<template>
  <article
    class="border border-default bg-default p-6"
    data-testid="document-lesson"
  >
    <PdfDownloadButton
      v-if="hasPdf"
      class="mb-4"
      :course-slug="courseSlug"
      :lesson-id="lessonId"
    />
    <LessonDocument
      v-if="document"
      :tree="document"
    />
    <div class="mt-8 border-t border-default pt-6">
      <MarkComplete
        :lesson-id="lessonId"
        :completed="completed"
        :preview="preview"
        @completed="emit('completed')"
      />
    </div>
  </article>
</template>
