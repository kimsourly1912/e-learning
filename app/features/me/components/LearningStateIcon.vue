<script setup lang="ts">
defineProps<{ kind: "courses" | "finished" | "certificates" | "error" }>();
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
        v-if="kind === 'courses'"
        d="M12 6c-2.4-2-5.7-2.5-9-1v13c3.3-1.5 6.6-1 9 1 2.4-2 5.7-2.5 9-1V5c-3.3-1.5-6.6-1-9 1Zm0 0v13"
      />
      <template v-else-if="kind === 'finished'">
        <circle cx="12" cy="12" r="8.5" />
        <path d="m8.5 12 2.3 2.3 4.7-4.7" />
      </template>
      <template v-else-if="kind === 'certificates'">
        <path d="M8 18H5a1.5 1.5 0 0 1-1.5-1.5v-11A1.5 1.5 0 0 1 5 4h14a1.5 1.5 0 0 1 1.5 1.5V10M7 8h9M7 12h3m2.5 3.5V21l3-1.5 3 1.5v-5.5" />
        <circle cx="15.5" cy="13.5" r="3.5" />
      </template>
      <template v-else>
        <circle cx="12" cy="12" r="8.5" />
        <path d="M12 8v4m0 3.5h.01" />
      </template>
    </svg>
  </span>
</template>
