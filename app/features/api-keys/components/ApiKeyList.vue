<script setup lang="ts">
import type { ApiKeyView } from "#shared/contracts/api-key";
import { endsSoon, isExpired, lastUsedText, startText } from "~/features/api-keys/utils/key-view";
import { formatDay } from "~/utils/day";
import { scopeLabel } from "~/features/api-keys/utils/messages";

// The author's keys: name, first characters, scopes in words, created, expires and last used. Never the key itself (the
// server doesn't send it). A key past its expiry that is still listed says "Expired"; one that ends within 7 days says "Ends soon". The server decides everything;
// this only shows its answer and asks to revoke.

defineProps<{ keys: readonly ApiKeyView[]; now: number; revoking?: string | null }>();
const emit = defineEmits<{ revoke: [key: ApiKeyView] }>();
</script>

<template>
  <div
    class="border border-default bg-default"
    data-testid="api-key-list"
  >
    <div class="hidden grid-cols-[minmax(0,2fr)_minmax(0,2fr)_1fr_1fr_1fr_auto] gap-4 border-b border-default bg-muted px-4 py-3 text-2xs font-medium uppercase tracking-label text-muted md:grid">
      <span>Name</span>
      <span>Can do</span>
      <span>Created</span>
      <span>Expires</span>
      <span>Last used</span>
      <span class="w-20" />
    </div>
    <ul class="divide-y divide-default">
      <li
        v-for="key in keys"
        :key="key.id"
        class="grid items-center gap-x-4 gap-y-2 px-4 py-3 md:grid-cols-[minmax(0,2fr)_minmax(0,2fr)_1fr_1fr_1fr_auto]"
        data-testid="api-key-row"
      >
        <div class="min-w-0">
          <p
            class="font-medium break-words"
            data-testid="api-key-name"
          >
            {{ key.name }}
          </p>
          <p
            class="font-mono text-xs text-muted"
            data-testid="api-key-start"
          >
            {{ startText(key) }}
          </p>
        </div>
        <div
          class="flex flex-wrap gap-1.5"
          data-testid="api-key-scopes"
        >
          <UBadge
            v-for="scope in key.scopes"
            :key="scope"
            variant="outline"
            color="neutral"
          >
            {{ scopeLabel(scope) }}
          </UBadge>
        </div>
        <p
          class="text-sm"
          data-testid="api-key-created"
        >
          <span class="text-muted md:hidden">Created </span>{{ formatDay(key.createdAt) }}
        </p>
        <p
          class="flex flex-wrap items-center gap-2 text-sm"
          data-testid="api-key-expires"
        >
          <span><span class="text-muted md:hidden">Expires </span>{{ formatDay(key.expiresAt) }}</span>
          <UBadge
            v-if="isExpired({ key, now })"
            color="error"
            variant="subtle"
            data-testid="api-key-expired"
          >
            Expired
          </UBadge>
          <UBadge
            v-else-if="endsSoon({ key, now })"
            color="warning"
            variant="subtle"
            data-testid="api-key-ends-soon"
          >
            Ends soon
          </UBadge>
        </p>
        <p
          class="text-sm"
          data-testid="api-key-last-used"
        >
          <span class="text-muted md:hidden">Last used </span>{{ lastUsedText(key) }}
        </p>
        <div class="md:flex md:w-20 md:justify-end">
          <UButton
            color="error"
            variant="outline"
            size="sm"
            icon="i-lucide-trash-2"
            :loading="revoking === key.id"
            :disabled="!!revoking"
            :aria-label="`Revoke ${key.name}`"
            data-testid="api-key-revoke"
            @click="emit('revoke', key)"
          >
            Revoke
          </UButton>
        </div>
      </li>
    </ul>
  </div>
</template>
