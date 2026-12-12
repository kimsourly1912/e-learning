<script setup lang="ts">
import * as v from "valibot";
import type { CertificateVerifyView } from "#shared/contracts/certificate";
import { certificateNameSchema } from "#shared/profiles";
import { rpcCurrentVersion, rpcErrorCode, rpcRequestId, useRpc } from "~/utils/rpc";
import { certificateIdFromInput, verifyPath } from "./certificate-link";
import { formatIssuedOn } from "./format";
import { certificateErrorMessage } from "./messages";

// The author's typo fix (plan M11, decided Dec 12): paste the learner's verify link, or the bare certificate id, type
// the right name. There is no lookup page: the form reads the id from what you paste and shows the certificate it
// found, so you see whose name you are about to change. The server decides who may fix: it answers 403 to anyone else.
// Version: a certificate starts at 1 and only a fix changes it, so the first try sends 1 (or the version of the last
// fix made here). When someone else fixed it first the server answers 409 with its version: the form reloads the
// certificate, shows the current name and sends that version only when you press the button again.

const rpc = useRpc();
const toast = useToast();
const LOOKUP_PAUSE_MS = 400;

const link = ref("");
const fullName = ref("");
const found = ref<CertificateVerifyView | null>(null);
const lookupState = ref<"idle" | "loading" | "missing" | "failed">("idle");
const version = ref(1);
const saving = ref(false);
const error = ref<string | null>(null);
let lookupTimer: ReturnType<typeof setTimeout> | undefined;
let lookupRun = 0;

const certificateId = computed(() => certificateIdFromInput(link.value));
const linkError = computed(() => (link.value.trim() !== "" && !certificateId.value ? "Paste the learner's verify link or the certificate id." : null));
const nameError = computed(() => {
  if (fullName.value.trim() === "") return null;
  const result = v.safeParse(certificateNameSchema, fullName.value);
  return result.success ? null : (result.issues[0]?.message ?? null);
});
const canFix = computed(() => Boolean(certificateId.value) && lookupState.value !== "missing" && fullName.value.trim() !== "" && !nameError.value);

async function lookup(id: string) {
  const run = (lookupRun += 1);
  lookupState.value = "loading";
  try {
    const view = await rpc.certificate.verify({ certificateId: id });
    if (run !== lookupRun) return;
    found.value = view;
    lookupState.value = "idle";
  } catch (caught) {
    if (run !== lookupRun) return;
    found.value = null;
    lookupState.value = ["CERTIFICATE_NOT_FOUND", "VALIDATION_FAILED"].includes(rpcErrorCode(caught)) ? "missing" : "failed";
  }
}

watch(certificateId, (id) => {
  clearTimeout(lookupTimer);
  lookupRun += 1;
  found.value = null;
  version.value = 1;
  error.value = null;
  lookupState.value = "idle";
  if (id) lookupTimer = setTimeout(() => void lookup(id), LOOKUP_PAUSE_MS);
});

onBeforeUnmount(() => clearTimeout(lookupTimer));

async function fix() {
  const id = certificateId.value;
  const parsed = v.safeParse(certificateNameSchema, fullName.value);
  if (!id || !parsed.success) return;
  saving.value = true;
  error.value = null;
  try {
    const result = await rpc.certificate.fixName({ certificateId: id, expectedVersion: version.value, fullName: parsed.output });
    version.value = result.version;
    toast.add({ title: "Name fixed", description: `The certificate now says ${result.fullName}. The learner's PDF is rebuilt on the next download.` });
    fullName.value = "";
    await lookup(id);
  } catch (caught) {
    const code = rpcErrorCode(caught);
    error.value = certificateErrorMessage(code);
    if (code === "UNKNOWN" || code === "INTERNAL") {
      const requestId = rpcRequestId(caught);
      if (requestId) error.value += ` (reference ${requestId})`;
    }
    if (code === "VERSION_CONFLICT") {
      version.value = rpcCurrentVersion(caught) ?? version.value;
      await lookup(id);
    }
    if (code === "CERTIFICATE_NOT_FOUND") lookupState.value = "missing";
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <form
    class="space-y-4"
    data-testid="fix-certificate-name"
    @submit.prevent="fix"
  >
    <UFormField
      label="Verify link or certificate id"
      help="The learner sends you their link, for example https://…/verify/7GqLx2…"
      :error="linkError ?? undefined"
    >
      <UInput
        v-model="link"
        class="w-full max-w-xl"
        autocomplete="off"
        data-testid="fix-link"
      />
    </UFormField>

    <p
      v-if="lookupState === 'loading'"
      class="text-sm text-muted"
    >
      Looking it up…
    </p>
    <p
      v-else-if="lookupState === 'missing'"
      class="text-sm text-error"
      role="alert"
      data-testid="fix-missing"
    >
      No certificate found with that id.
    </p>
    <p
      v-else-if="lookupState === 'failed'"
      class="text-sm text-error"
      role="alert"
    >
      Couldn't look it up. Check the connection; you can still press the button.
    </p>
    <div
      v-else-if="found && certificateId"
      class="rounded-md border border-default p-3 text-sm"
      data-testid="fix-found"
    >
      <p>
        Now says <span
          class="font-medium"
          data-testid="fix-current-name"
        >{{ found.fullName }}</span>
      </p>
      <p class="text-muted">
        {{ found.courseTitle }} · {{ formatIssuedOn(found.issuedAt) }} ·
        <NuxtLink
          :to="verifyPath(certificateId)"
          class="text-primary hover:underline"
          target="_blank"
        >verify page</NuxtLink>
      </p>
    </div>

    <UFormField
      label="Correct full name"
      help="Latin letters (A to Z, accents allowed), spaces, hyphens and apostrophes."
      :error="nameError ?? undefined"
    >
      <UInput
        v-model="fullName"
        class="w-full max-w-sm"
        autocomplete="off"
        data-testid="fix-name"
      />
    </UFormField>

    <p
      v-if="error"
      class="text-sm text-error"
      role="alert"
      data-testid="fix-error"
    >
      {{ error }}
    </p>

    <UButton
      type="submit"
      label="Fix the name"
      icon="i-lucide-pencil"
      :loading="saving"
      :disabled="!canFix"
      data-testid="fix-submit"
    />
  </form>
</template>
