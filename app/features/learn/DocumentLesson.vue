<script setup lang="ts">
import type { DocumentTree } from "#shared/documents";
import { LessonDocument } from "~/features/documents";
import { rpcErrorCode, useRpc } from "~/utils/rpc";

// A document lesson: the author's text as the render tree the server built from the saved Markdown (decision 0046),
// the optional PDF, and "Mark as complete" at the end (spec "Document lessons"). The PDF comes through the Worker
// after the session check (document.download), never from a public link.

const props = defineProps<{
  courseSlug: string;
  lessonId: string;
  /** The render tree, or null while the lesson is locked (the server sends nothing then). */
  document: DocumentTree | null;
  hasPdf: boolean;
  completed: boolean;
  /** The author's preview: nothing is saved. */
  preview: boolean;
}>();

const emit = defineEmits<{ completed: [] }>();
const toast = useToast();
const marking = ref(false);
const downloading = ref(false);

async function markComplete() {
  marking.value = true;
  try {
    const result = await useRpc().progress.completeDocument({ lessonId: props.lessonId });
    if (result.completed) emit("completed");
  } catch (error) {
    toast.add({ color: "error", title: "Couldn't save", description: `Please try again (${rpcErrorCode(error)}).` });
  } finally {
    marking.value = false;
  }
}

async function downloadPdf() {
  downloading.value = true;
  try {
    const file = await useRpc().document.download({ courseSlug: props.courseSlug, lessonId: props.lessonId });
    const url = URL.createObjectURL(file);
    const link = window.document.createElement("a");
    link.href = url;
    link.download = `${props.courseSlug}.pdf`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  } catch (error) {
    toast.add({ color: "error", title: "Couldn't download the PDF", description: `Please try again (${rpcErrorCode(error)}).` });
  } finally {
    downloading.value = false;
  }
}
</script>

<template>
  <article
    class="border border-default bg-default p-6"
    data-testid="document-lesson"
  >
    <UButton
      v-if="hasPdf"
      class="mb-4"
      color="neutral"
      variant="outline"
      icon="i-lucide-file-down"
      label="Download PDF"
      :loading="downloading"
      data-testid="download-pdf"
      @click="downloadPdf"
    />
    <LessonDocument
      v-if="document"
      :tree="document"
    />
    <div class="mt-8 border-t border-default pt-6">
      <p
        v-if="preview"
        class="text-sm text-muted"
      >
        Preview: "Mark as complete" saves nothing for you.
      </p>
      <p
        v-else-if="completed"
        class="flex items-center gap-2 text-success"
        data-testid="document-done"
      >
        <UIcon
          name="i-lucide-circle-check"
          class="size-5"
        />
        Done
      </p>
      <UButton
        v-else
        icon="i-lucide-check"
        label="Mark as complete"
        :loading="marking"
        data-testid="mark-complete"
        @click="markComplete"
      />
    </div>
  </article>
</template>
