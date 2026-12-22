<script setup lang="ts">
import { API_KEY_MAX_ACTIVE } from "#shared/api-keys";
import type { ApiKeyView } from "#shared/contracts/api-key";
import { API_KEY_GUIDE_PATH } from "~/features/api-keys/utils/guide";
import { apiKeyErrorMessage } from "~/features/api-keys/utils/messages";
import { useAuthorErrors } from "~/features/authoring";
import { useConfirm } from "~/utils/confirm";
import { rpcErrorCode, useRpc } from "~/utils/rpc";
import ApiKeyList from "./ApiKeyList.vue";
import CreateApiKeyDialog from "./CreateApiKeyDialog.vue";

// The author's API keys (M22, decision 0058): list, create (the key is shown once, inside the dialog) and revoke. The
// author area is SPA (routeRules); the server allows only the author and decides every rule, this page explains its answer.

const { report } = useAuthorErrors();
const toast = useToast();
const askConfirm = useConfirm();

const keys = ref<ApiKeyView[]>([]);
const loading = ref(true);
const blocked = ref<string | null>(null);
/** Any other failed load (network, server error): shown with a retry instead of an empty page. */
const loadError = ref<string | null>(null);
const createOpen = ref(false);
const revoking = ref<string | null>(null);
/** The clock the "Expired" labels compare with, taken when the list was loaded. */
const now = ref(Date.now());

async function load() {
  loadError.value = null;
  try {
    keys.value = await useRpc().apiKey.list();
    now.value = Date.now();
  } catch (error) {
    const code = rpcErrorCode(error);
    if (code === "FORBIDDEN") blocked.value = apiKeyErrorMessage(code);
    else if (code === "UNAUTHENTICATED") await report(error);
    else loadError.value = apiKeyErrorMessage(code);
  } finally {
    loading.value = false;
  }
}

// Whatever happened in the create dialog, the list is the server's truth when it closes. A create that lost its
// connection may still have made a key the author never saw, and that key counts toward the limit.
watch(createOpen, (isOpen) => {
  if (!isOpen) void load();
});

async function revoke(key: ApiKeyView) {
  if (revoking.value) return;
  const confirmed = await askConfirm({
    title: `Revoke "${key.name}"?`,
    description: `Anything that uses this key (${key.start ?? "el_"}…) stops working at once. This can't be undone.`,
    confirmLabel: "Revoke key",
    icon: "i-lucide-trash-2",
  });
  if (!confirmed) return;
  revoking.value = key.id;
  try {
    await useRpc().apiKey.revoke({ id: key.id });
    toast.add({ title: `Revoked "${key.name}"` });
  } catch (error) {
    const code = rpcErrorCode(error);
    if (code === "UNAUTHENTICATED") await report(error);
    else toast.add({ title: apiKeyErrorMessage(code), color: "error" });
  } finally {
    revoking.value = null;
  }
  // Whatever the answer was, the list is the server's truth.
  await load();
}

onMounted(load);
</script>

<template>
  <UContainer class="max-w-5xl">
    <AuthorPageHeader
      title="API keys"
      :back="{ to: '/author', label: 'Author area' }"
      :description="`Let an AI agent send course files to your drafts. A key can't publish, delete or read answers. You can have ${API_KEY_MAX_ACTIVE} keys.`"
    >
      <template
        v-if="!loading && !blocked && !loadError"
        #actions
      >
        <UButton
          icon="i-lucide-key-round"
          data-testid="api-key-open"
          @click="createOpen = true"
        >
          Create API key
        </UButton>
      </template>
    </AuthorPageHeader>

    <p class="-mt-3 mb-6 text-sm">
      <NuxtLink
        :to="API_KEY_GUIDE_PATH"
        class="inline-flex items-center gap-1 underline"
        data-testid="api-keys-guide-link"
      >
        <UIcon
          name="i-lucide-book-open"
          class="size-4"
        />
        How to use an API key
      </NuxtLink>
    </p>

    <LoadingSkeleton
      v-if="loading"
      label="Loading API keys"
      data-testid="api-keys-loading"
    >
      <SkeletonRows :rows="2" />
    </LoadingSkeleton>
    <UAlert
      v-else-if="blocked"
      color="error"
      variant="subtle"
      :title="blocked"
    />
    <div v-else-if="loadError">
      <UAlert
        color="error"
        variant="subtle"
        role="alert"
        :title="loadError"
        data-testid="api-keys-load-error"
      />
      <UButton
        class="mt-3"
        color="neutral"
        variant="outline"
        data-testid="api-keys-retry"
        @click="load"
      >
        Try again
      </UButton>
    </div>
    <div
      v-else-if="keys.length === 0"
      class="flex flex-col items-center gap-2 border border-dashed border-default bg-default px-6 py-10 text-center"
      data-testid="api-keys-empty"
    >
      <UIcon
        name="i-lucide-key-round"
        class="size-8 text-muted"
      />
      <p class="font-medium">
        No API keys yet.
      </p>
      <p class="max-w-md text-sm text-muted">
        A key lets an AI agent send a course file to your drafts without opening the site. Learn what a course file
        holds in the
        <NuxtLink
          to="/course-format"
          class="underline"
          data-testid="api-keys-format-link"
        >course file format</NuxtLink>.
      </p>
    </div>
    <ApiKeyList
      v-else
      :keys="keys"
      :now="now"
      :revoking="revoking"
      @revoke="revoke"
    />

    <CreateApiKeyDialog v-model:open="createOpen" />
  </UContainer>
</template>
