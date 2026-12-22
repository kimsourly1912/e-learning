<script setup lang="ts">
import { rpcErrorCode, useRpc } from "~/utils/rpc";
import { reportErrorMessage } from "~/features/reports/utils/messages";

// The learner's confirm step for "Report nickname" (spec "Leaderboard"). It sends only the nickname: the server finds
// the learner, and refuses your own nickname, an unverified email and a repeat. Every refusal is shown here, in words.

const props = defineProps<{ nickname: string | null }>();
const emit = defineEmits<{ close: []; reported: [nickname: string]; sent: [] }>();

const rpc = useRpc();
const sending = ref(false);
const error = ref<string | null>(null);

const open = computed({
  get: () => props.nickname !== null,
  set: (value) => {
    if (!value) emit("close");
  },
});

watch(() => props.nickname, () => {
  error.value = null;
});

async function send() {
  const nickname = props.nickname;
  if (nickname === null || sending.value) return;
  sending.value = true;
  error.value = null;
  try {
    await rpc.report.create({ nickname });
    emit("reported", nickname);
    emit("sent");
    emit("close");
  } catch (caught) {
    const code = rpcErrorCode(caught);
    error.value = reportErrorMessage(code);
    // A repeat is already on the author's list: the button can stay off for this nickname.
    if (code === "ALREADY_REPORTED") emit("reported", nickname);
  } finally {
    sending.value = false;
  }
}
</script>

<template>
  <UModal
    v-model:open="open"
    title="Report this nickname?"
    description="An admin will look at it and may reset it. You can report each nickname once."
  >
    <template #body>
      <p class="text-sm">
        Nickname:
        <strong data-testid="report-nickname">{{ nickname }}</strong>
      </p>
      <UAlert
        v-if="error"
        class="mt-4"
        color="error"
        variant="subtle"
        :title="error"
        data-testid="report-error"
      />
    </template>
    <template #footer>
      <UButton
        color="neutral"
        variant="outline"
        label="Cancel"
        @click="emit('close')"
      />
      <UButton
        color="error"
        icon="i-lucide-flag"
        label="Report"
        :loading="sending"
        data-testid="report-confirm"
        @click="send"
      />
    </template>
  </UModal>
</template>
