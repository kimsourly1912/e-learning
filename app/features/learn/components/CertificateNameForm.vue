<script setup lang="ts">
import type { FormSubmitEvent } from "@nuxt/ui";
import * as v from "valibot";
import { certificateNameSchema } from "#shared/profiles";
import { profileErrorMessage } from "~/features/profiles";
import { rpcErrorCode, useRpc } from "~/utils/rpc";

// The full name printed on the certificate. Latin letters only for v1 (owner's decision, Dec 12, 2026); the same
// schema as the server, for an early message only. Saved on the profile with the version it loaded (409 on a stale
// one). An issued certificate keeps the name it was issued with.

const props = defineProps<{ current: string | null }>();
const emit = defineEmits<{ saved: [name: string]; cancel: []; locked: [] }>();

const schema = v.object({ name: certificateNameSchema });

const rpc = useRpc();
const state = reactive({ name: props.current ?? "" });
const version = ref<number | null>(null);
const saving = ref(false);
const error = ref<string | null>(null);

async function loadVersion() {
  try {
    version.value = (await rpc.profile.get()).version;
  } catch (caught) {
    error.value = profileErrorMessage(rpcErrorCode(caught));
  }
}

onMounted(loadVersion);

async function save(event: FormSubmitEvent<v.InferOutput<typeof schema>>) {
  if (version.value === null) return;
  saving.value = true;
  error.value = null;
  try {
    const view = await rpc.profile.update({ expectedVersion: version.value, certificateName: event.data.name });
    version.value = view.version;
    emit("saved", view.certificateName ?? event.data.name);
  } catch (caught) {
    const code = rpcErrorCode(caught);
    error.value = profileErrorMessage(code);
    if (code === "VERSION_CONFLICT") await loadVersion();
    // The server locked the name (a certificate exists): the page stops offering the edit.
    if (code === "CERTIFICATE_NAME_LOCKED") emit("locked");
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <UForm
    :schema="schema"
    :state="state"
    class="space-y-3 border border-default bg-default p-5"
    data-testid="certificate-name-form"
    @submit="save"
  >
    <UFormField
      label="Your full name for the certificate"
      name="name"
      help="Latin letters (A to Z, accents allowed), spaces, hyphens and apostrophes. Check it carefully: an issued certificate never changes."
    >
      <UInput
        v-model="state.name"
        autocomplete="name"
        class="w-full max-w-sm"
        data-testid="certificate-name"
      />
    </UFormField>
    <p
      v-if="error"
      class="text-sm text-error"
      role="alert"
    >
      {{ error }}
    </p>
    <div class="flex gap-2">
      <UButton
        type="submit"
        label="Save name"
        :loading="saving"
        :disabled="version === null"
        data-testid="certificate-name-save"
      />
      <UButton
        v-if="current"
        color="neutral"
        variant="ghost"
        label="Cancel"
        @click="emit('cancel')"
      />
    </div>
  </UForm>
</template>
