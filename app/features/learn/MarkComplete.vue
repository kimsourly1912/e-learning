<script setup lang="ts">
import { rpcErrorCode, useRpc } from "~/utils/rpc";

// The end of a document lesson for a signed-in user: "Mark as complete" (spec "Document lessons"), "Done" once it is,
// and a note in the author's preview, which saves nothing. The server decides; this only asks.

const props = defineProps<{
  lessonId: string;
  completed: boolean;
  /** The author's preview: nothing is saved. */
  preview: boolean;
}>();

const emit = defineEmits<{ completed: [] }>();
const toast = useToast();
const marking = ref(false);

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
</script>

<template>
  <p
    v-if="preview"
    class="text-sm text-muted"
    data-testid="document-preview-note"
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
</template>
