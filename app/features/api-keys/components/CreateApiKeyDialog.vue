<script setup lang="ts">
import type { FormSubmitEvent } from "@nuxt/ui";
import * as v from "valibot";
import { API_KEY_EXPIRY_DEFAULT_DAYS, API_KEY_NAME_MAX } from "#shared/api-keys";
import type { ApiKeyExpiryDays, ApiKeyScope } from "#shared/api-keys";
import { apiKeyCreateInputSchema } from "#shared/contracts/api-key";
import type { ApiKeyCreated, ApiKeyView } from "#shared/contracts/api-key";
import { REAUTH_QUERY } from "~/features/auth";
import { rpcErrorCode, rpcRequestId, useRpc } from "~/utils/rpc";
import { API_KEY_GUIDE_PATH } from "~/features/api-keys/utils/guide";
import { CREATE_UNCONFIRMED_MESSAGE, EXPIRY_ITEMS, KEY_SHOWN_ONCE_TEXT, SIGN_IN_AGAIN_CODES, apiKeyErrorMessage } from "~/features/api-keys/utils/messages";

// "Create API key" (M22, decision 0058), in two steps inside one dialog: the form, then the new key, shown once.
//
// The full key lives in ONE place: the `shownKey` ref below. It is never given to a parent, an event, a store, the URL,
// storage or a log. Every way the dialog closes (Done, the X, Escape, a click outside, the parent) goes through
// `forgetKey()`, which empties it, so a closed dialog holds no key. The parent only learns that a key was made, from
// the key's view without its text. The server decides every rule; the form only gives earlier messages.

const open = defineModel<boolean>("open", { required: true });
const emit = defineEmits<{ created: [view: ApiKeyView] }>();

const route = useRoute();
const schema = v.object({
  name: apiKeyCreateInputSchema.entries.name,
  expiresInDays: apiKeyCreateInputSchema.entries.expiresInDays,
});

const state = reactive<{ name: string; expiresInDays: ApiKeyExpiryDays; replaceDrafts: boolean }>({
  name: "",
  expiresInDays: API_KEY_EXPIRY_DEFAULT_DAYS,
  replaceDrafts: false,
});
const saving = ref(false);
const errorCode = ref<string | null>(null);
const error = ref<string | null>(null);

/** The only copy of the key in this page. */
const shownKey = ref<string | null>(null);
const copied = ref<"yes" | "failed" | null>(null);
let copiedTimer: ReturnType<typeof setTimeout> | undefined;

const needsSignIn = computed(() => errorCode.value !== null && SIGN_IN_AGAIN_CODES.includes(errorCode.value));
const signInTarget = computed(() => ({ path: "/sign-in", query: { returnTo: route.path, ...REAUTH_QUERY } }));

function forgetKey() {
  shownKey.value = null;
  copied.value = null;
  clearTimeout(copiedTimer);
}

function resetForm() {
  state.name = "";
  state.expiresInDays = API_KEY_EXPIRY_DEFAULT_DAYS;
  state.replaceDrafts = false;
  errorCode.value = null;
  error.value = null;
}

function updateOpen(next: boolean) {
  // While the request is out, closing would hide the one chance to see the key.
  if (saving.value) return;
  open.value = next;
}

// Whoever closes the dialog (the buttons, Escape, a click outside, the parent setting `open`), the key goes.
watch(open, (isOpen) => {
  if (isOpen) return;
  forgetKey();
  resetForm();
});
onBeforeUnmount(forgetKey);

function toView(created: ApiKeyCreated): ApiKeyView {
  // Everything but the key's text, so the parent never holds it.
  const { key: _key, ...view } = created;
  return view;
}

async function submit(event: FormSubmitEvent<v.InferOutput<typeof schema>>) {
  if (saving.value) return;
  saving.value = true;
  errorCode.value = null;
  error.value = null;
  const scopes: ApiKeyScope[] = state.replaceDrafts ? ["course:replace"] : [];
  try {
    const created = await useRpc().apiKey.create({ name: event.data.name, expiresInDays: event.data.expiresInDays, scopes });
    shownKey.value = created.key;
    emit("created", toView(created));
  } catch (caught) {
    const code = rpcErrorCode(caught);
    errorCode.value = code;
    // An answer the server gave says what was refused. Without one, the key may exist: say so.
    if (code === "UNKNOWN" || code === "INTERNAL") {
      const requestId = rpcRequestId(caught);
      error.value = CREATE_UNCONFIRMED_MESSAGE + (requestId ? ` (reference ${requestId})` : "");
    } else {
      error.value = apiKeyErrorMessage(code);
    }
  } finally {
    saving.value = false;
  }
}

async function copyKey() {
  if (!shownKey.value) return;
  clearTimeout(copiedTimer);
  try {
    await navigator.clipboard.writeText(shownKey.value);
    copied.value = "yes";
  } catch {
    // No clipboard (an insecure page, or the browser refused): the field is selectable, so the key can still be copied by hand.
    copied.value = "failed";
  }
  copiedTimer = setTimeout(() => {
    copied.value = null;
  }, 3000);
}
</script>

<template>
  <UModal
    :open="open"
    :title="shownKey ? 'Your new API key' : 'Create an API key'"
    :description="shownKey
      ? 'Copy the key now. It is shown only once.'
      : 'A key lets an AI agent send course files to your drafts. It can\'t publish, delete or read answers.'"
    :dismissible="!saving"
    :close="!saving"
    :ui="{ footer: 'justify-end' }"
    @update:open="updateOpen"
  >
    <template #body>
      <div
        v-if="shownKey"
        class="space-y-4"
        data-testid="api-key-shown"
      >
        <div class="flex gap-2">
          <UInput
            :model-value="shownKey"
            readonly
            class="min-w-0 flex-1"
            :ui="{ base: 'font-mono' }"
            autocomplete="off"
            aria-label="Your new API key"
            data-testid="api-key-value"
            @focus="($event.target as HTMLInputElement).select()"
          />
          <UButton
            color="neutral"
            variant="outline"
            :icon="copied === 'yes' ? 'i-lucide-check' : 'i-lucide-copy'"
            data-testid="api-key-copy"
            @click="copyKey"
          >
            {{ copied === "yes" ? "Copied" : "Copy" }}
          </UButton>
        </div>
        <p
          v-if="copied === 'failed'"
          class="text-sm text-warning"
          role="status"
          data-testid="api-key-copy-failed"
        >
          Your browser didn't allow copying. Select the key above and copy it by hand.
        </p>
        <UAlert
          color="warning"
          variant="subtle"
          icon="i-lucide-triangle-alert"
          :title="KEY_SHOWN_ONCE_TEXT"
          data-testid="api-key-once-warning"
        />
        <!-- A new tab, so this page and the key in it stay. Only a path goes in the link, never the key. -->
        <NuxtLink
          :to="API_KEY_GUIDE_PATH"
          target="_blank"
          rel="noopener noreferrer"
          class="inline-flex items-center gap-1 text-sm underline"
          data-testid="api-key-guide-link"
        >
          How to use this key (opens in a new tab)
          <UIcon
            name="i-lucide-external-link"
            class="size-4"
          />
        </NuxtLink>
      </div>

      <UForm
        v-else
        id="create-api-key"
        :schema="schema"
        :state="state"
        class="space-y-5"
        @submit="submit"
      >
        <UFormField
          label="Name"
          name="name"
          help="So you can tell your keys apart, for example the agent that uses it."
        >
          <UInput
            v-model="state.name"
            :maxlength="API_KEY_NAME_MAX"
            autocomplete="off"
            class="w-full"
            :disabled="saving"
            data-testid="api-key-name-input"
          />
        </UFormField>

        <UFormField
          label="Expires after"
          name="expiresInDays"
        >
          <URadioGroup
            v-model="state.expiresInDays"
            :items="EXPIRY_ITEMS"
            orientation="horizontal"
            :disabled="saving"
            data-testid="api-key-expiry"
          />
        </UFormField>

        <fieldset class="space-y-3">
          <legend class="mb-2 text-sm font-medium">
            What the key can do
          </legend>
          <UCheckbox
            :model-value="true"
            disabled
            label="Import as new draft"
            description="Always on. Makes a new draft only you can see."
            data-testid="api-key-scope-import"
          />
          <UCheckbox
            v-model="state.replaceDrafts"
            :disabled="saving"
            label="Replace drafts"
            description="Overwrites a draft. On a published course, fills its private update, which you still review and publish. The key can also see the titles of all your courses, drafts included."
            data-testid="api-key-scope-replace"
          />
        </fieldset>

        <UAlert
          v-if="error"
          color="error"
          variant="subtle"
          :title="error"
          role="alert"
          data-testid="api-key-create-error"
        >
          <template
            v-if="needsSignIn"
            #description
          >
            <NuxtLink
              :to="signInTarget"
              class="underline"
              data-testid="api-key-sign-in-link"
            >
              Sign in again
            </NuxtLink>
            and come back here.
          </template>
        </UAlert>
      </UForm>
    </template>

    <template #footer>
      <template v-if="shownKey">
        <UButton
          data-testid="api-key-done"
          @click="updateOpen(false)"
        >
          Done
        </UButton>
      </template>
      <template v-else>
        <UButton
          color="neutral"
          variant="outline"
          :disabled="saving"
          data-testid="api-key-cancel"
          @click="updateOpen(false)"
        >
          Cancel
        </UButton>
        <UButton
          type="submit"
          form="create-api-key"
          icon="i-lucide-key-round"
          :loading="saving"
          data-testid="api-key-create"
        >
          Create key
        </UButton>
      </template>
    </template>
  </UModal>
</template>
