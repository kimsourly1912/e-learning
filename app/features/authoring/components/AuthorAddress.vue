<script setup lang="ts">
import type { AddressInfo } from "~/features/authoring/utils/address";

// Copy and Open for the address of a course or lesson. The address itself isn't shown (it is long and made of ids) and
// the author never types it (decision 0054). Until the course is published the public page answers 404, so a line says when it goes
// live; Open is left off where the address would not open yet.

const props = defineProps<{ address: AddressInfo; label?: string; /** The buttons sit beside the label, not under it. */ inline?: boolean }>();

const toast = useToast();
const origin = useRequestURL().origin;
const url = computed(() => `${origin}${props.address.path}`);

async function copy() {
  try {
    await navigator.clipboard.writeText(url.value);
    toast.add({ title: "Address copied" });
  } catch {
    // The address shows only here, so it can still be copied by hand.
    toast.add({ title: "Couldn't copy the address. Copy it by hand:", description: url.value, color: "warning", ui: { description: "break-all" } });
  }
}
</script>

<template>
  <div
    class="space-y-1.5"
    data-testid="author-address"
  >
    <div :class="inline ? 'flex flex-wrap items-center justify-between gap-2' : 'space-y-1.5'">
      <p class="text-sm font-medium">
        {{ label ?? "Address" }}
      </p>
      <div class="flex flex-wrap items-center gap-2">
      <UButton
        color="neutral"
        variant="outline"
        size="sm"
        icon="i-lucide-copy"
        label="Copy"
        data-testid="author-address-copy"
        @click="copy"
      />
      <UButton
        v-if="address.canOpen"
        :href="address.path"
        target="_blank"
        external
        color="neutral"
        variant="outline"
        size="sm"
        icon="i-lucide-arrow-up-right"
        label="Open"
        data-testid="author-address-open"
      />
      </div>
    </div>
    <p
      v-if="!address.live"
      class="text-xs text-muted"
      data-testid="author-address-note"
    >
      It goes live when you publish the course.
    </p>
  </div>
</template>
