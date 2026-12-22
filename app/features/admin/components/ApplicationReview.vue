<script setup lang="ts">
import type { FormSubmitEvent } from "@nuxt/ui";
import * as v from "valibot";
import { DECISION_REASON_MAX, decisionReasonSchema } from "#shared/authors";
import type { AdminApplicationView } from "#shared/contracts/admin";
import { useConfirm } from "~/utils/confirm";
import { formatDay } from "~/utils/day";
import { rpcErrorCode, useRpc } from "~/utils/rpc";
import { ADMIN_ONLY, APPLICATION_BADGES, adminErrorMessage } from "~/features/admin/utils/messages";

// One author request (M27): the answers, the account, and the decision. A decision sends the version that was read; a
// 409 says what happened and reads the request again. Everything the applicant typed is shown as text, and the link
// is opened only by the admin's own click.

const props = defineProps<{ id: string }>();
const rpc = useRpc();
const route = useRoute();
const askConfirm = useConfirm();
const toast = useToast();

const request = ref<AdminApplicationView | null>(null);
const blocked = ref(false);
const problem = ref<string | null>(null);
const busy = ref(false);
const rejecting = ref(false);
const rejectSchema = v.object({ reason: decisionReasonSchema });
const reject = reactive({ reason: "" });

const DAY_MS = 24 * 60 * 60 * 1000;
const accountAge = computed(() => {
  const created = request.value?.account.createdAt;
  if (created === undefined) return "";
  const days = Math.max(0, Math.floor((Date.now() - created) / DAY_MS));
  const age = days === 0 ? "Less than a day" : days === 1 ? "1 day" : `${days} days`;
  return `${age} old (made ${formatDay(created)})`;
});
// The server accepts https links only; anything else is never made clickable.
const link = computed(() => {
  const url = request.value?.sampleUrl;
  return url && url.startsWith("https://") ? url : null;
});

/** Returns what to say about a failure; sends a signed-out admin to sign in. */
async function explain(error: unknown) {
  const code = rpcErrorCode(error);
  if (code === "UNAUTHENTICATED") await navigateTo({ path: "/sign-in", query: { returnTo: route.fullPath } });
  else if (code === "FORBIDDEN") blocked.value = true;
  else problem.value = adminErrorMessage(code);
  return code;
}

async function load() {
  try {
    request.value = await rpc.admin.application.get({ id: props.id });
  } catch (error) {
    await explain(error);
  }
}

const DECIDED = {
  approved: "This request was already approved.",
  rejected: "This request was already rejected.",
  withdrawn: "The applicant withdrew this request.",
} as const;

interface DecideOptions {
  action: () => Promise<AdminApplicationView>;
  done: string;
}

async function decide(options: DecideOptions) {
  const { action, done } = options;
  if (busy.value) return false;
  busy.value = true;
  problem.value = null;
  try {
    request.value = await action();
    toast.add({ title: done });
    return true;
  } catch (error) {
    const code = await explain(error);
    if (["APPLICATION_DECIDED", "VERSION_CONFLICT", "ALREADY_AUTHOR", "APPLICATION_NOT_FOUND"].includes(code)) {
      await load();
      const status = request.value?.status;
      if (code === "APPLICATION_DECIDED" && status && status !== "pending") problem.value = DECIDED[status];
    }
    return false;
  } finally {
    busy.value = false;
  }
}

async function approve() {
  const current = request.value;
  if (!current) return;
  const confirmed = await askConfirm({
    title: "Approve this request?",
    description: `${current.publicName} becomes an author and can publish courses. They get an email.`,
    confirmLabel: "Approve",
    icon: "i-lucide-check",
    danger: false,
  });
  if (!confirmed) return;
  await decide({
    action: () => rpc.admin.application.approve({ id: current.id, expectedVersion: current.version }),
    done: "Approved",
  });
}

async function sendRejection(event: FormSubmitEvent<v.InferOutput<typeof rejectSchema>>) {
  const current = request.value;
  if (!current) return;
  const ok = await decide({
    action: () => rpc.admin.application.reject({ id: current.id, expectedVersion: current.version, reason: event.data.reason }),
    done: "Rejected",
  });
  // The typed reason stays when the request changed, for a second try; the dialog shows nothing about the new state.
  rejecting.value = false;
  if (ok) reject.reason = "";
}

onMounted(load);
</script>

<template>
  <div class="space-y-4">
    <UAlert
      v-if="blocked"
      color="warning"
      variant="subtle"
      :title="ADMIN_ONLY"
      data-testid="admin-only"
    />
    <template v-else>
      <UAlert
        v-if="problem"
        color="warning"
        variant="subtle"
        :title="problem"
        role="alert"
        data-testid="review-problem"
      />
      <LoadingSkeleton
        v-if="!request && !problem"
        label="Loading the request"
      >
        <SkeletonPanel :fields="3" />
      </LoadingSkeleton>
      <template v-if="request">
        <section class="border border-default bg-default p-5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="text-base font-semibold break-words">
              {{ request.publicName }}
            </h2>
            <UBadge
              :color="APPLICATION_BADGES[request.status].color"
              :label="APPLICATION_BADGES[request.status].label"
              variant="subtle"
              data-testid="request-status"
            />
          </div>
          <p class="mt-1 text-xs text-muted">
            Sent {{ formatDay(request.createdAt) }}<template v-if="request.decidedAt !== null">
              · decided {{ formatDay(request.decidedAt) }}
            </template>
          </p>
          <dl class="mt-4 space-y-3 text-sm">
            <div>
              <dt class="text-2xs font-medium uppercase tracking-label text-muted">
                What they'll teach
              </dt>
              <dd class="mt-1 whitespace-pre-line break-words">
                {{ request.teaches }}
              </dd>
            </div>
            <div>
              <dt class="text-2xs font-medium uppercase tracking-label text-muted">
                Sample link
              </dt>
              <dd class="mt-1 break-all">
                <a
                  v-if="link"
                  :href="link"
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  class="underline"
                  data-testid="sample-link"
                >{{ link }}</a>
                <span v-else>{{ request.sampleUrl ?? "None" }}</span>
              </dd>
            </div>
            <div v-if="request.decisionReason">
              <dt class="text-2xs font-medium uppercase tracking-label text-muted">
                Reason for rejection
              </dt>
              <dd class="mt-1 whitespace-pre-line break-words">
                {{ request.decisionReason }}
              </dd>
            </div>
          </dl>
        </section>

        <section class="border border-default bg-default p-5">
          <h2 class="text-base font-semibold">
            The account
          </h2>
          <dl class="mt-3 grid gap-3 text-sm sm:grid-cols-3">
            <div>
              <dt class="text-2xs font-medium uppercase tracking-label text-muted">
                Age
              </dt>
              <dd
                class="mt-1 tabular-nums"
                data-testid="account-age"
              >
                {{ accountAge }}
              </dd>
            </div>
            <div>
              <dt class="text-2xs font-medium uppercase tracking-label text-muted">
                Email verified
              </dt>
              <dd class="mt-1">
                {{ request.account.emailVerified ? "Yes" : "No" }}
              </dd>
            </div>
            <div>
              <dt class="text-2xs font-medium uppercase tracking-label text-muted">
                Courses finished
              </dt>
              <dd class="mt-1 tabular-nums">
                {{ request.account.coursesFinished }}
              </dd>
            </div>
          </dl>
        </section>

        <div
          v-if="request.status === 'pending'"
          class="flex gap-2"
        >
          <UButton
            icon="i-lucide-check"
            label="Approve"
            :loading="busy && !rejecting"
            :disabled="busy"
            data-testid="approve"
            @click="approve"
          />
          <UButton
            color="error"
            variant="outline"
            label="Reject"
            :disabled="busy"
            data-testid="reject"
            @click="rejecting = true"
          />
        </div>
      </template>
    </template>

    <UModal
      v-model:open="rejecting"
      title="Reject this request?"
      description="The applicant reads the reason on their page and in an email. They may apply again in 30 days."
    >
      <template #body>
        <UForm
          :schema="rejectSchema"
          :state="reject"
          class="space-y-4"
          @submit="sendRejection"
        >
          <UFormField
            label="Reason"
            name="reason"
          >
            <AutoTextarea
              v-model="reject.reason"
              :rows="4"
              :maxlength="DECISION_REASON_MAX"
              autofocus
              class="w-full"
            />
          </UFormField>
          <div class="flex justify-end gap-2">
            <UButton
              color="neutral"
              variant="outline"
              label="Cancel"
              :disabled="busy"
              @click="rejecting = false"
            />
            <UButton
              type="submit"
              color="error"
              label="Reject request"
              :loading="busy"
              data-testid="reject-confirm"
            />
          </div>
        </UForm>
      </template>
    </UModal>
  </div>
</template>
