<script setup lang="ts">
import { rpcErrorCode, useRpc } from "~/utils/rpc";
import { saveFile } from "~/features/certificates/utils/save-file";

// Downloads one of the signed-in learner's own certificates as a PDF. The server finds it by id and session user, so
// another learner's id answers 404 like an unknown one.

const props = defineProps<{ certificateId: string }>();

const rpc = useRpc();
const toast = useToast();
const loading = ref(false);

async function download() {
  loading.value = true;
  try {
    saveFile(await rpc.certificate.download({ certificateId: props.certificateId }));
  } catch (caught) {
    const code = rpcErrorCode(caught);
    toast.add({
      color: "error",
      title: "Couldn't download the certificate",
      description: code === "CERTIFICATE_NOT_FOUND" ? "This certificate isn't in your account." : "Please try again in a moment.",
    });
  } finally {
    loading.value = false;
  }
}
</script>

<template>
  <UButton
    size="sm"
    icon="i-lucide-download"
    label="Download PDF"
    :loading="loading"
    data-testid="certificate-download"
    @click="download"
  />
</template>
