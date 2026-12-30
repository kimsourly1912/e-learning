<script setup lang="ts">
defineProps<{
  scene: "accounts" | "authors" | "requests" | "courses" | "reports" | "nicknames" | "categories" | "certificates" | "activity" | "inbox";
  marker?: "search" | "check";
  compact?: boolean;
}>();
</script>

<template>
  <svg
    aria-hidden="true"
    focusable="false"
    viewBox="0 0 160 96"
    class="block max-w-full shrink-0 text-muted"
    :class="compact ? 'h-8 w-auto' : 'h-24 w-40'"
    :data-empty-scene="scene"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
  >
    <path
      d="M25 17h110v62H25z"
      fill="var(--ui-bg-muted)"
      stroke="var(--ui-border)"
      stroke-dasharray="3 5"
    />
    <path
      d="M12 31h12m-6-6v12m117 31h13m-6-6v12M37 86h12m6 0h2m47-76h13"
      class="text-accent"
      opacity=".65"
    />
    <g fill="var(--ui-bg)">
      <g v-if="scene === 'accounts'">
        <path d="M47 34h76v37H47z" fill="var(--ui-bg-elevated)" />
        <path d="M37 25h76v37H37z" />
        <circle cx="55" cy="38" r="4.5" />
        <path d="M47 54v-2a8 8 0 0 1 16 0v2zm25-15h25m-25 10h16" />
      </g>
      <g v-else-if="scene === 'authors'">
        <path d="M44 24h58v48H44z" />
        <circle cx="64" cy="39" r="5" />
        <path d="M54 58v-2a10 10 0 0 1 20 0v2zm31-11 25-25 8 8-25 25-11 3zm20-20 8 8" />
      </g>
      <g v-else-if="scene === 'requests'">
        <path d="M57 22h47v50H57z" />
        <path d="M66 32h28m-28 8h18M43 46h74v26H43z" />
        <path d="m43 46 37 18 37-18" fill="none" />
      </g>
      <g v-else-if="scene === 'courses'">
        <path d="M40 31h80v40H40z" fill="var(--ui-bg-elevated)" />
        <path d="M45 24h17c8 0 14 3 18 8 4-5 10-8 18-8h17v39H98c-8 0-14 3-18 8-4-5-10-8-18-8H45zm35 8v39M54 37h13m-13 10h17m22-10h13m-17 10h17" />
      </g>
      <g v-else-if="scene === 'reports'">
        <path d="M56 70V25m0 2c22-17 31 12 54-2v27c-23 14-32-15-54 2" />
        <path d="M46 71h33" />
      </g>
      <g v-else-if="scene === 'nicknames'">
        <path d="M59 36h55v30h-13v9L86 66H59z" fill="var(--ui-bg-elevated)" />
        <path d="M40 24h61v31H67L53 65V55H40z" />
        <path d="M51 36h37m-37 8h26" />
      </g>
      <g v-else-if="scene === 'categories'">
        <path d="M42 30h24l7 8h41v33H42z" />
        <path d="M42 71l11-25h68l-7 25z" fill="var(--ui-bg-elevated)" />
        <path d="M60 55h22" />
      </g>
      <g v-else-if="scene === 'certificates'">
        <path d="M42 25h74v43H42z" />
        <path d="M51 34h56v25H51zm9 8h16m-16 9h12m19 8-4 18 9-5 8 5-4-18" />
        <circle cx="96" cy="57" r="9" />
      </g>
      <g v-else-if="scene === 'activity'">
        <path d="M54 23h41l12 12v37H54zm41 0v12h12M65 36h15m-15 11h28m-28 10h17m-17 8h12" />
        <circle cx="102" cy="61" r="14" />
        <path d="M102 53v8l5 3" fill="none" />
      </g>
      <g v-else>
        <path d="M42 49l10-22h51l11 22v22H42z" />
        <path d="M42 49h23l5 8h17l5-8h22M61 37h33" />
      </g>
    </g>
    <g
      v-if="marker === 'search'"
      class="text-accent"
      fill="var(--ui-bg)"
      stroke-width="2.5"
    >
      <circle cx="111" cy="61" r="13" />
      <path d="m120.5 70.5 9 9" />
    </g>
    <g
      v-else-if="marker === 'check'"
      class="text-success"
      fill="var(--ui-bg)"
      stroke-width="2.5"
    >
      <circle cx="113" cy="62" r="13" />
      <path d="m107 62 4 4 8-8" fill="none" />
    </g>
  </svg>
</template>
