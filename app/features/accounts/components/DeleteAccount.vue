<script setup lang="ts">
import { REAUTH_QUERY } from "~/features/auth";
import { rpcErrorCode, rpcRequestId, useRpc } from "~/utils/rpc";
import { DELETE_CONFIRM_WORD, accountErrorMessage } from "~/features/accounts/utils/messages";

// The danger section of settings (plan M13). Typing DELETE only slows a mistake down: the server decides everything
// (who the account is, the 24-hour sign-in rule, the admin and author rules).

const confirmation = ref("");
const deleting = ref(false);
const errorCode = ref<string | null>(null);
const error = ref<string | null>(null);

const confirmed = computed(() => confirmation.value === DELETE_CONFIRM_WORD);
// These two answers need a new sign-in, not a retry.
const needsSignIn = computed(() => errorCode.value === "REAUTH_REQUIRED" || errorCode.value === "UNAUTHENTICATED");

async function deleteAccount() {
  if (!confirmed.value || deleting.value) return;
  deleting.value = true;
  errorCode.value = null;
  error.value = null;
  try {
    await useRpc().account.delete();
  } catch (caught) {
    const code = rpcErrorCode(caught);
    errorCode.value = code;
    error.value = accountErrorMessage(code);
    if (code === "UNKNOWN" || code === "INTERNAL") {
      const requestId = rpcRequestId(caught);
      if (requestId) error.value += ` (reference ${requestId})`;
    }
    deleting.value = false;
    return;
  }
  // Full page load: the session is gone, and the stale cookie then reads as a visitor on the home page.
  await navigateTo("/", { external: true });
}
</script>

<template>
  <section
    class="border border-error bg-default p-5"
    data-testid="delete-account"
  >
    <h2 class="text-base font-semibold text-error">
      Delete my account
    </h2>
    <p class="mt-2 text-sm">
      This removes your profile, your progress, your points, your place on the leaderboard and your certificates. It
      can't be undone. Links to your certificates will show "not found". If you're an author, your draft courses are
      deleted too.
    </p>
    <p
      class="mt-2 text-sm"
      data-testid="delete-pdf-reminder"
    >
      Download your certificate PDFs first.
      <NuxtLink
        to="/my-learning"
        class="underline"
      >
        Open My learning
      </NuxtLink>
    </p>

    <UFormField
      class="mt-4"
      :label="`Type ${DELETE_CONFIRM_WORD} to confirm`"
    >
      <UInput
        v-model="confirmation"
        class="w-full max-w-xs"
        autocomplete="off"
        :disabled="deleting"
        data-testid="delete-confirm-input"
      />
    </UFormField>

    <UAlert
      v-if="error"
      class="mt-4"
      color="error"
      variant="subtle"
      :title="error"
      role="alert"
      data-testid="delete-error"
    >
      <template
        v-if="needsSignIn"
        #description
      >
        <NuxtLink
          :to="{ path: '/sign-in', query: { returnTo: '/settings', ...REAUTH_QUERY } }"
          class="underline"
          data-testid="delete-sign-in-link"
        >
          Sign in again
        </NuxtLink>
        and come back to settings.
      </template>
    </UAlert>

    <UButton
      class="mt-4"
      color="error"
      :loading="deleting"
      :disabled="!confirmed"
      data-testid="delete-account-button"
      @click="deleteAccount"
    >
      Delete my account
    </UButton>
  </section>
</template>
