<script setup lang="ts">
defineProps<{ kind: "empty" | "error" }>();
</script>

<template>
  <span class="grid size-11 shrink-0 place-items-center border border-secondary/25 bg-secondary/10 text-accent">
    <svg
      aria-hidden="true"
      class="size-5"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.75"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      <path
        v-if="kind === 'empty'"
        d="M8 4h8v5a4 4 0 0 1-8 0V4Zm0 2H4v2a3 3 0 0 0 3 3h1m8-5h4v2a3 3 0 0 1-3 3h-1m-4 2v4m-4 3v-1a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v1Z"
      />
      <template v-else>
        <circle cx="12" cy="12" r="8.5" />
        <path d="M12 8v4m0 3.5h.01" />
      </template>
    </svg>
  </span>
</template>
