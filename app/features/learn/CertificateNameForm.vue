<script setup lang="ts">
import * as v from "valibot";
import { certificateNameSchema } from "#shared/profiles";
import { profileErrorMessage } from "~/features/profiles";
import { rpcErrorCode, useRpc } from "~/utils/rpc";

// The full name printed on the certificate. Latin letters only for v1 (owner's decision, Dec 12, 2026); the same
// schema as the server, for an early message only. Saved on the profile with the version it loaded (409 on a stale
// one). An issued certificate keeps the name it was issued with.

const props = defineProps<{ current: string | null }>();
const emit = defineEmits<{ saved: [name: string]; cancel: []; locked: [] }>();

const rpc = useRpc();
const name = ref(props.current ?? "");
const version = ref<number | null>(null);
const saving = ref(false);
const error = ref<string | null>(null);

const nameError = computed(() => {
  if (name.value.trim() === "") return null;
  const result = v.safeParse(certificateNameSchema, name.value);
  return result.success ? null : (result.issues[0]?.message ?? null);
});

async function loadVersion() {
  try {
    version.value = (await rpc.profile.get()).version;
  } catch (caught) {
    error.value = profileErrorMessage(rpcErrorCode(caught));
  }
}

onMounted(loadVersion);

async function save() {
  const parsed = v.safeParse(certificateNameSchema, name.value);
  if (!parsed.success || version.value === null) return;
  saving.value = true;
  error.value = null;
  try {
    const view = await rpc.profile.update({ expectedVersion: version.value, certificateName: parsed.output });
    version.value = view.version;
    emit("saved", view.certificateName ?? parsed.output);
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
  <form
    class="space-y-3 rounded-lg border border-default p-4"
    data-testid="certificate-name-form"
    @submit.prevent="save"
  >
    <UFormField
      label="Your full name for the certificate"
      help="Latin letters (A to Z, accents allowed), spaces, hyphens and apostrophes. Check it carefully: an issued certificate never changes."
      :error="nameError ?? undefined"
    >
      <UInput
        v-model="name"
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
        :disabled="!!nameError || name.trim() === '' || version === null"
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
  </form>
</template>
