<script setup lang="ts">
import type { FormSubmitEvent } from "@nuxt/ui";
import * as v from "valibot";
import { DECISION_REASON_MAX, decisionReasonSchema } from "#shared/authors";
import { REAUTH_QUERY } from "~/features/auth";
import { adminActionErrorMessage } from "~/features/admin/utils/messages";
import { rpcErrorCode } from "~/utils/rpc";

// One admin action on an account or a course (M28): what it does, a reason if it takes one, and the button. The page
// mounts it for one action and takes it away when it closes. An error keeps it open with the reason typed.

const props = defineProps<{
  title: string;
  description: string;
  confirmLabel: string;
  danger: boolean;
  /** Who reads the reason, under the field. Left out: the action takes no reason, so there is no field (decision 0085). */
  reasonHelp?: string;
  /** Does the action, with the reason (empty when it takes none). It throws the server's error. */
  action: (reason: string) => Promise<void>;
}>();
const emit = defineEmits<{
  close: [];
  /** Someone else changed what is being acted on: the page reads it again. */
  stale: [];
}>();

const route = useRoute();

const schema = v.object({ reason: props.reasonHelp ? decisionReasonSchema : v.string() });
const state = reactive({ reason: "" });
const busy = ref(false);
const problem = ref<string | null>(null);
const signInAgain = ref(false);
// Signing in again while signed in: without `reauth` the sign-in page sends the admin straight on.
const signInTarget = computed(() => ({ path: "/sign-in", query: { returnTo: route.fullPath, ...REAUTH_QUERY } }));

async function send(event: FormSubmitEvent<v.InferOutput<typeof schema>>) {
  if (busy.value) return;
  busy.value = true;
  problem.value = null;
  signInAgain.value = false;
  try {
    await props.action(event.data.reason);
    emit("close");
  } catch (error) {
    const code = rpcErrorCode(error);
    if (code === "UNAUTHENTICATED") {
      await navigateTo({ path: "/sign-in", query: { returnTo: route.fullPath } });
      return;
    }
    signInAgain.value = code === "REAUTH_REQUIRED";
    problem.value = adminActionErrorMessage(code);
    if (code === "INVALID_STATE" || code === "VERSION_CONFLICT") emit("stale");
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <UModal
    :open="true"
    :title="props.title"
    :description="props.description"
    :dismissible="!busy"
    :close="!busy"
    @update:open="(open: boolean) => { if (!open) emit('close') }"
  >
    <template #body>
      <UForm
        :schema="schema"
        :state="state"
        class="space-y-4"
        @submit="send"
      >
        <UFormField
          v-if="props.reasonHelp"
          label="Reason"
          name="reason"
          :help="props.reasonHelp"
          :hint="`${state.reason.length}/${DECISION_REASON_MAX}`"
          :ui="{ hint: 'tabular-nums' }"
        >
          <AutoTextarea
            v-model="state.reason"
            :rows="4"
            :maxlength="DECISION_REASON_MAX"
            autofocus
            class="w-full"
          />
        </UFormField>
        <UAlert
          v-if="problem"
          color="error"
          variant="subtle"
          :title="problem"
          role="alert"
          data-testid="action-problem"
        />
        <UButton
          v-if="signInAgain"
          :to="signInTarget"
          color="neutral"
          variant="outline"
          label="Sign in again"
          data-testid="action-sign-in"
        />
        <div class="flex justify-end gap-2">
          <UButton
            color="neutral"
            variant="outline"
            label="Cancel"
            :disabled="busy"
            @click="emit('close')"
          />
          <UButton
            type="submit"
            :color="props.danger ? 'error' : 'primary'"
            :label="props.confirmLabel"
            :loading="busy"
            data-testid="action-confirm"
          />
        </div>
      </UForm>
    </template>
  </UModal>
</template>
