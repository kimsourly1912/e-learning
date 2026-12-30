<script setup lang="ts">
import type { AdminAuditEvent } from "#shared/contracts/admin";
import { auditActionLabel } from "~/features/admin/utils/audit-labels";
import { adminErrorMessage } from "~/features/admin/utils/messages";
import { formatDayTime } from "~/utils/day";
import { rpcErrorCode, useRpc } from "~/utils/rpc";

// The newest things authors and admins did, on the Overview: the top of the audit log's first page. The Overview itself
// tells a refused account so.

const SHOWN = 5;

const rpc = useRpc();
const events = ref<AdminAuditEvent[] | null>(null);
const problem = ref<string | null>(null);

async function load() {
  problem.value = null;
  try {
    events.value = (await rpc.admin.audit.list({ page: 1 })).events.slice(0, SHOWN);
  } catch (error) {
    problem.value = adminErrorMessage(rpcErrorCode(error));
  }
}
onMounted(load);

function actorName(actor: AdminAuditEvent["actor"]) {
  if (actor.kind === "account") return actor.publicName ?? actor.email;
  return actor.kind === "deleted" ? "Deleted account" : "Owner's script";
}
</script>

<template>
  <section aria-labelledby="activity-heading">
    <div class="flex items-baseline justify-between gap-3">
      <h2
        id="activity-heading"
        class="text-base font-semibold"
      >
        Recent activity
      </h2>
      <NuxtLink
        to="/admin/audit"
        class="text-sm text-muted hover:underline"
      >
        View audit log
      </NuxtLink>
    </div>
    <UAlert
      v-if="problem"
      class="mt-3"
      color="error"
      variant="subtle"
      :title="problem"
      :actions="[{ label: 'Try again', color: 'neutral', variant: 'outline', onClick: load }]"
    />
    <LoadingSkeleton
      v-else-if="!events"
      label="Loading recent activity"
      class="mt-3"
    >
      <SkeletonRows :rows="SHOWN" />
    </LoadingSkeleton>
    <div
      v-else-if="events.length === 0"
      class="mt-3 flex flex-col items-center gap-3 border border-dashed border-default bg-default px-6 py-10 text-center text-sm text-muted"
    >
      <AdminEmptyIllustration scene="activity" />
      <p>Nothing has happened yet.</p>
    </div>
    <ul
      v-else
      class="mt-3 divide-y divide-default border border-default bg-default"
    >
      <li
        v-for="event in events"
        :key="event.id"
        class="px-4 py-3 text-sm"
        data-testid="activity-row"
      >
        <p class="font-medium">
          {{ auditActionLabel(event.action) }}
        </p>
        <p class="mt-0.5 text-xs text-muted break-words tabular-nums">
          {{ actorName(event.actor) }} · {{ formatDayTime(event.createdAt) }}
        </p>
      </li>
    </ul>
  </section>
</template>
