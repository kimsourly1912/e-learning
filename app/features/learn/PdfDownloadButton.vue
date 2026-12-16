<script setup lang="ts">
import { rpcErrorCode, useRpc } from "~/utils/rpc";

// "Download PDF" for a document lesson. The PDF comes through the Worker after the session check (document.download),
// never from a public link; the button is only shown where the server said the caller may have it.

const props = defineProps<{
  courseSlug: string;
  lessonId: string;
}>();

const toast = useToast();
const downloading = ref(false);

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
  <UButton
    color="neutral"
    variant="outline"
    icon="i-lucide-file-down"
    label="Download PDF"
    :loading="downloading"
    data-testid="download-pdf"
    @click="downloadPdf"
  />
</template>
