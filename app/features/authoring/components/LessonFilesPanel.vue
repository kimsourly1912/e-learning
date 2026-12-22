<script setup lang="ts">
import type { LessonView } from "#shared/contracts/lesson";
import type { ImportCurrent, LoadedLessonFile } from "~/features/authoring/utils/lesson-import";
import FilePickButton from "./FilePickButton.vue";
import LessonFileTools from "./LessonFileTools.vue";

// A document lesson's files, under its settings: the PDF learners can download, and the lesson itself as a .md file.

const props = defineProps<{
  lesson: LessonView;
  /** A PDF change is on its way. */
  uploading: boolean;
  /** A save is on its way: a PDF change has to wait for it. */
  pdfDisabled: boolean;
  /** What Import .md compares a file with. */
  current: ImportCurrent;
  /** The version the form was filled from: what a file with no version of its own is saved against. */
  loadedVersion: number;
  unsaved: boolean;
  /** The editor isn't ready for a file, or a save is on its way. */
  importDisabled: boolean;
}>();
const emit = defineEmits<{
  uploadPdf: [file: File];
  removePdf: [];
  load: [file: LoadedLessonFile];
}>();
</script>

<template>
  <div class="space-y-3">
    <h2 class="text-base font-semibold">
      Files
    </h2>
    <div>
      <div class="flex items-center justify-between gap-2">
        <h3 class="text-sm font-medium">
          PDF for learners (optional)
        </h3>
        <a
          v-if="props.lesson.pdfUrl"
          :href="props.lesson.pdfUrl"
          class="text-sm underline"
          aria-label="Download the attached PDF"
        >
          Download
        </a>
      </div>
      <p class="text-xs text-muted">
        At most 10 MB. Only signed-in learners get it.
      </p>
      <div class="mt-2 flex flex-wrap items-center gap-2">
        <FilePickButton
          :label="props.lesson.pdfUrl ? 'Replace PDF' : 'Attach PDF'"
          accept="application/pdf"
          :loading="props.uploading"
          :disabled="props.pdfDisabled"
          @pick="emit('uploadPdf', $event)"
        />
        <UButton
          v-if="props.lesson.pdfUrl"
          size="sm"
          variant="ghost"
          color="error"
          :disabled="props.uploading || props.pdfDisabled"
          @click="emit('removePdf')"
        >
          Remove PDF
        </UButton>
      </div>
    </div>
    <LessonFileTools
      :lesson-id="props.lesson.id"
      :current="props.current"
      :loaded-version="props.loadedVersion"
      :unsaved="props.unsaved"
      :disabled="props.importDisabled"
      @load="emit('load', $event)"
    />
  </div>
</template>
