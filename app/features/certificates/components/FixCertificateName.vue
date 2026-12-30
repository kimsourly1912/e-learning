<script setup lang="ts">
import type { FormSubmitEvent } from "@nuxt/ui";
import * as v from "valibot";
import type { CertificateVerifyView } from "#shared/contracts/certificate";
import { certificateNameSchema } from "#shared/profiles";
import { REAUTH_QUERY } from "~/features/auth";
import { rpcCurrentVersion, rpcErrorCode, rpcRequestId, useRpc } from "~/utils/rpc";
import { certificateIdFromInput, verifyPath } from "~/features/certificates/utils/certificate-link";
import { formatIssuedOn } from "~/features/certificates/utils/format";
import { certificateErrorMessage } from "~/features/certificates/utils/messages";

// The admin's typo fix (plan M11; the admin's since M28, decision 0078): paste the learner's verify link, or the bare certificate id, type
// the right name. There is no lookup page: the form reads the id from what you paste and shows the certificate it
// found, so you see whose name you are about to change. The server decides who may fix: it answers 403 to anyone else.
// Version: a certificate starts at 1 and only a fix changes it, so the first try sends 1 (or the version of the last
// fix made here). When someone else fixed it first the server answers 409 with its version: the form reloads the
// certificate, shows the current name and sends that version only when you press the button again.

const rpc = useRpc();
const toast = useToast();
const route = useRoute();
const signInAgain = ref(false);
// Signing in again while signed in: without `reauth` the sign-in page sends the admin straight on.
const signInTarget = computed(() => ({ path: "/sign-in", query: { returnTo: route.fullPath, ...REAUTH_QUERY } }));
const LOOKUP_PAUSE_MS = 400;

const schema = v.object({
  link: v.pipe(
    v.string(),
    v.check((value) => certificateIdFromInput(value) !== null, "Paste the learner's verify link or the certificate id."),
  ),
  fullName: certificateNameSchema,
});
const state = reactive({ link: "", fullName: "" });
const found = ref<CertificateVerifyView | null>(null);
const lookupState = ref<"idle" | "loading" | "missing" | "failed">("idle");
const version = ref(1);
const saving = ref(false);
const error = ref<string | null>(null);
let lookupTimer: ReturnType<typeof setTimeout> | undefined;
let lookupRun = 0;

const certificateId = computed(() => certificateIdFromInput(state.link));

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

async function fix(event: FormSubmitEvent<v.InferOutput<typeof schema>>) {
  const id = certificateIdFromInput(event.data.link);
  if (!id || lookupState.value === "missing") return;
  saving.value = true;
  error.value = null;
  signInAgain.value = false;
  try {
    const result = await rpc.admin.certificate.fixName({ certificateId: id, expectedVersion: version.value, fullName: event.data.fullName });
    version.value = result.version;
    toast.add({ title: "Name fixed", description: `The certificate now says ${result.fullName}. The learner's PDF is rebuilt on the next download.` });
    state.fullName = "";
    await lookup(id);
  } catch (caught) {
    const code = rpcErrorCode(caught);
    error.value = certificateErrorMessage(code);
    signInAgain.value = code === "REAUTH_REQUIRED";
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
  <UForm
    :schema="schema"
    :state="state"
    class="space-y-4"
    data-testid="fix-certificate-name"
    @submit="fix"
  >
    <UFormField
      label="Verify link or certificate id"
      name="link"
      help="The learner sends you their link, for example https://…/verify/7GqLx2…"
    >
      <UInput
        v-model="state.link"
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
      class="flex items-center gap-2 text-sm text-error"
      role="alert"
      data-testid="fix-missing"
    >
      <AdminEmptyIllustration scene="certificates" marker="search" compact />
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
      class="border border-default bg-muted p-3 text-sm"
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
      name="fullName"
      help="Latin letters (A to Z, accents allowed), spaces, hyphens and apostrophes."
    >
      <UInput
        v-model="state.fullName"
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
      v-if="signInAgain"
      :to="signInTarget"
      color="neutral"
      variant="outline"
      label="Sign in again"
      data-testid="fix-sign-in"
      class="mr-2"
    />

    <UButton
      type="submit"
      label="Fix the name"
      icon="i-lucide-pencil"
      :loading="saving"
      :disabled="lookupState === 'missing'"
      data-testid="fix-submit"
    />
  </UForm>
</template>
