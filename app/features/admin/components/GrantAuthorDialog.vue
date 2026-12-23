<script setup lang="ts">
import type { AdminAuthorLookupView } from "#shared/contracts/admin";
import { adminErrorMessage } from "~/features/admin/utils/messages";
import { rpcErrorCode, useRpc } from "~/utils/rpc";

// Who the typed email belongs to, before they are made an author (M28, decision 0078). An account that can't become one
// shows why and can't be confirmed. The server checks everything again when it grants.

const props = defineProps<{ email: string; publicName: string; person: AdminAuthorLookupView }>();
const emit = defineEmits<{ close: []; granted: [result: { publicName: string; closedApplication: boolean }] }>();

const rpc = useRpc();
const busy = ref(false);
const problem = ref<string | null>(null);

const AUTHOR_STATUS = { none: "Not an author", active: "An author", revoked: "Author access revoked" } as const;
const facts = computed(() => [
  { label: "Nickname", value: props.person.nickname ?? "Not set" },
  { label: "Email verified", value: props.person.emailVerified ? "Yes" : "No" },
  { label: "Author status", value: AUTHOR_STATUS[props.person.authorStatus] },
  { label: "Suspended", value: props.person.suspended ? "Yes" : "No" },
]);

async function grant() {
  if (busy.value || props.person.refusal) return;
  busy.value = true;
  problem.value = null;
  try {
    emit("granted", await rpc.admin.author.grant({ email: props.email, publicName: props.publicName }));
    emit("close");
  } catch (error) {
    problem.value = adminErrorMessage(rpcErrorCode(error));
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <UModal
    :open="true"
    title="Make this person an author?"
    :description="`${props.email} will publish as “${props.publicName}” and get an email.`"
    :dismissible="!busy"
    :close="!busy"
    @update:open="(open: boolean) => { if (!open) emit('close') }"
  >
    <template #body>
      <div class="space-y-4">
        <dl
          class="grid gap-3 text-sm sm:grid-cols-2"
          data-testid="grant-person"
        >
          <div
            v-for="fact in facts"
            :key="fact.label"
          >
            <dt class="text-2xs font-medium uppercase tracking-label text-muted">
              {{ fact.label }}
            </dt>
            <dd class="mt-1 break-words">
              {{ fact.value }}
            </dd>
          </div>
        </dl>
        <UAlert
          v-if="props.person.refusal"
          color="warning"
          variant="subtle"
          :title="adminErrorMessage(props.person.refusal)"
          data-testid="grant-refusal"
        />
        <UAlert
          v-if="problem"
          color="error"
          variant="subtle"
          :title="problem"
          role="alert"
          data-testid="grant-dialog-problem"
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
            label="Make author"
            :loading="busy"
            :disabled="props.person.refusal !== null"
            data-testid="grant-confirm"
            @click="grant"
          />
        </div>
      </div>
    </template>
  </UModal>
</template>
