<script setup lang="ts">
import type { BoardEntry } from "#shared/contracts/leaderboard";
import BoardStateIcon from "./BoardStateIcon.vue";

// One board: rank, avatar, nickname and points. Your own row is highlighted (the server says which, from the session).
// The report button is for signed-in verified learners and never on your own row; the page decides `canReport`.

defineProps<{
  entries: readonly BoardEntry[];
  canReport: boolean;
  /** Nicknames this browser already reported, so their button stays off. */
  reported: ReadonlySet<string>;
  emptyTitle: string;
  emptyDescription?: string;
  compact?: boolean;
  testId: string;
}>();
const emit = defineEmits<{ report: [nickname: string] }>();
</script>

<template>
  <div
    v-if="entries.length === 0"
    class="flex gap-3 border border-default bg-default p-5"
    :class="compact ? 'items-center' : 'min-h-56 flex-col items-center justify-center text-center'"
    :data-testid="`${testId}-empty`"
  >
    <BoardStateIcon kind="empty" />
    <div>
      <component
        :is="compact ? 'h3' : 'h2'"
        class="text-base font-semibold"
      >
        {{ emptyTitle }}
      </component>
      <p
        v-if="emptyDescription"
        class="mt-1 text-sm text-muted"
      >
        {{ emptyDescription }}
      </p>
    </div>
  </div>
  <ol
    v-else
    class="divide-y divide-default border border-default bg-default"
    :data-testid="testId"
  >
    <li
      v-for="entry in entries"
      :key="entry.rank"
      class="flex items-center gap-3 p-3"
      :class="entry.isMe ? 'shadow-[inset_3px_0_0_var(--ui-secondary)]' : ''"
      :data-testid="`${testId}-row`"
      :data-me="entry.isMe"
    >
      <span class="w-8 shrink-0 text-center font-semibold tabular-nums">{{ entry.rank }}</span>
      <img
        :src="`/avatars/${entry.avatarId}.svg`"
        alt=""
        width="36"
        height="36"
        loading="lazy"
        decoding="async"
        class="size-9 shrink-0"
      >
      <span class="min-w-0 flex-1 truncate font-medium">
        {{ entry.nickname }}
        <span
          v-if="entry.isMe"
          class="ms-1 text-xs font-normal text-accent"
        >(you)</span>
      </span>
      <span class="shrink-0 tabular-nums">{{ entry.points }} pts</span>
      <UButton
        v-if="canReport && !entry.isMe"
        size="xs"
        color="neutral"
        variant="ghost"
        icon="i-lucide-flag"
        :label="reported.has(entry.nickname) ? 'Reported' : 'Report'"
        :aria-label="`Report the nickname ${entry.nickname}`"
        :disabled="reported.has(entry.nickname)"
        data-testid="board-report"
        @click="emit('report', entry.nickname)"
      />
    </li>
  </ol>
</template>
