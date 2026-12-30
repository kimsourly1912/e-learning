<script setup lang="ts">
import { auditActionLabel, isSeriousAction } from "~/features/admin/utils/audit-labels";
import type { AuditEntry } from "~/features/admin/utils/audit-feed";
import { formatDayTimeSeconds, formatTimeSeconds } from "~/utils/day";

// One row of the audit log: when, what was done to what, and who did it. Repeats of one action are one row, which opens
// to every time.

const props = defineProps<{ entry: AuditEntry }>();

const open = ref(false);
const listId = useId();
const event = computed(() => props.entry.events[0]);
const count = computed(() => props.entry.events.length);

const targetPage = computed(() => {
  const { canOpenTarget, targetType, targetId } = event.value;
  if (!canOpenTarget) return null;
  if (targetType === "user") return `/admin/users/${targetId}`;
  if (targetType === "course") return { path: "/admin/courses", query: { courseId: targetId } };
  return null;
});
const targetLabel = computed(() => {
  if (event.value.targetName) return event.value.targetName;
  // The log keeps no names, and a category has one until it is deleted.
  if (event.value.action === "category.create" || event.value.action === "category.update") return "(deleted since)";
  if (!targetPage.value) return null;
  return event.value.targetType === "course" ? "View course" : "View account";
});
</script>

<template>
  <li
    class="px-4 py-3 text-sm"
    data-testid="audit-row"
  >
    <div class="grid gap-x-4 gap-y-1 sm:grid-cols-[6rem_minmax(0,1fr)_minmax(0,14rem)] sm:items-baseline">
      <div class="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1 wrap-anywhere sm:col-start-2 sm:row-start-1">
        <p
          class="font-medium"
          :class="isSeriousAction(event.action) ? 'text-error' : 'text-highlighted'"
        >
          {{ auditActionLabel(event.action) }}
        </p>
        <NuxtLink
          v-if="targetLabel && targetPage"
          :to="targetPage"
          class="min-w-0 text-default underline decoration-dotted underline-offset-4 hover:decoration-solid"
          data-testid="audit-target-link"
        >{{ targetLabel }}</NuxtLink>
        <span
          v-else-if="targetLabel"
          class="min-w-0"
          :class="event.targetName ? '' : 'text-muted'"
        >{{ targetLabel }}</span>
        <UButton
          v-if="count > 1"
          size="xs"
          color="neutral"
          variant="soft"
          class="-my-1 self-center tabular-nums"
          :label="`${count} times`"
          :trailing-icon="open ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'"
          :aria-expanded="open"
          :aria-controls="open ? listId : undefined"
          data-testid="audit-repeats"
          @click="open = !open"
        />
      </div>
      <!-- On a phone the time and the person share the second line. -->
      <div class="flex min-w-0 flex-wrap gap-x-2 text-xs text-muted sm:contents">
        <time
          class="shrink-0 tabular-nums sm:col-start-1 sm:row-start-1"
          :datetime="new Date(event.createdAt).toISOString()"
          :aria-label="formatDayTimeSeconds(event.createdAt)"
        >{{ formatTimeSeconds(event.createdAt) }}</time>
        <span
          class="min-w-0 truncate sm:col-start-3 sm:row-start-1 sm:text-end"
          data-testid="audit-actor"
        >
          <span class="sr-only">by </span>
          <NuxtLink
            v-if="event.actor.kind === 'account'"
            :to="`/admin/users/${event.actor.userId}`"
            :title="event.actor.publicName ?? event.actor.email"
            class="hover:text-highlighted hover:underline"
          >{{ event.actor.publicName ?? event.actor.email }}</NuxtLink>
          <template v-else>{{ event.actor.kind === "deleted" ? "Deleted account" : "Owner's script" }}</template>
        </span>
      </div>
    </div>
    <ul
      v-if="open"
      :id="listId"
      class="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted tabular-nums sm:ms-28"
      aria-label="Every time"
    >
      <li
        v-for="one in entry.events"
        :key="one.id"
      >
        <time :datetime="new Date(one.createdAt).toISOString()">{{ formatTimeSeconds(one.createdAt) }}</time>
      </li>
    </ul>
  </li>
</template>
