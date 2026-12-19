<script setup lang="ts">
import type { AddressInfo } from "./address";

// The address of a course or lesson, read only, with Copy and Open. The author never types it: it is made from the
// row's id (decision 0054). Until the course is published the public page answers 404, so the box says when it goes
// live; Open is left off where the address would not open yet.

const props = defineProps<{ address: AddressInfo; label?: string }>();

const toast = useToast();
const origin = useRequestURL().origin;
const url = computed(() => `${origin}${props.address.path}`);

async function copy() {
  try {
    await navigator.clipboard.writeText(url.value);
    toast.add({ title: "Address copied" });
  } catch {
    toast.add({ title: "Couldn't copy the address. Select it and copy it by hand.", color: "warning" });
  }
}
</script>

<template>
  <div
    class="space-y-1.5"
    data-testid="author-address"
  >
    <p class="text-sm font-medium">
      {{ label ?? "Address" }}
    </p>
    <div class="flex items-center gap-2">
      <p
        class="min-w-0 flex-1 break-all border border-default bg-muted px-2.5 py-1.5 text-sm"
        data-testid="author-address-url"
      >
        {{ url }}
      </p>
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
    <p
      v-if="!address.live"
      class="text-xs text-muted"
      data-testid="author-address-note"
    >
      This address goes live when you publish the course.
    </p>
  </div>
</template>
