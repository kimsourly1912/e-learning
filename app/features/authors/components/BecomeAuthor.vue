<script setup lang="ts">
import type { FormSubmitEvent } from "@nuxt/ui";
import * as v from "valibot";
import { PUBLIC_NAME_MAX, SAMPLE_URL_MAX, TEACHES_MAX, publicNameSchema, sampleUrlSchema, teachesSchema } from "#shared/authors";
import type { MyApplicationView } from "#shared/contracts/author";
import { fetchSessionUser, useTurnstile } from "~/features/auth";
import { requestMeSummary } from "~/features/me";
import { useConfirm } from "~/utils/confirm";
import { formatDay } from "~/utils/day";
import { rpcErrorCode, useRpc } from "~/utils/rpc";
import { authorsErrorMessage } from "~/features/authors/utils/messages";

// A learner's request to become an author (M27, decision 0067). The server decides who may send one and when
// (authorApplication.mine); this shows which of its answers applies. Everything a person typed is shown as text.

const rpc = useRpc();
const route = useRoute();
const askConfirm = useConfirm();
const toast = useToast();

const view = ref<MyApplicationView | null>(null);
/** Only asked when the server offers neither the form nor a waiting request: why not? */
const account = ref<{ isAuthor: boolean; emailVerified: boolean } | null>(null);
const loadFailed = ref(false);
const busy = ref(false);
const notice = ref<string | null>(null);

type State = "waiting" | "author" | "form" | "rejected" | "closed" | "revoked" | "verify" | "refused";

const state = computed<State | null>(() => {
  const current = view.value;
  if (!current) return null;
  if (current.application?.status === "pending") return "waiting";
  if (current.revoked) return "revoked";
  if (account.value?.isAuthor) return "author";
  if (current.canApply) return "form";
  if (current.application?.status === "rejected" && current.reapplyAt !== null) return "rejected";
  if (!current.applicationsOpen) return "closed";
  if (account.value && !account.value.emailVerified) return "verify";
  return "refused";
});

const fields = reactive({ publicName: "", teaches: "", sampleUrl: "" });
// The same field schemas the server uses, for early messages only. The link is optional: empty is left out.
const schema = v.object({
  publicName: publicNameSchema,
  teaches: teachesSchema,
  sampleUrl: v.pipe(v.string(), v.trim(), v.check((value) => value === "" || v.is(sampleUrlSchema, value), "Use a link that starts with https://")),
});

const turnstileElement = ref<HTMLElement | null>(null);
const turnstile = useTurnstile(turnstileElement);

async function signIn() {
  await navigateTo({ path: "/sign-in", query: { returnTo: route.fullPath } });
}

async function show(next: MyApplicationView) {
  if (next.application?.status !== "pending" && !next.canApply) {
    const [summary, user] = await Promise.all([rpc.me.summary({ courseIds: [] }), fetchSessionUser()]);
    account.value = { isAuthor: summary.signedIn && summary.isAuthor, emailVerified: user?.emailVerified !== false };
  } else account.value = null;
  view.value = next;
}

async function load() {
  loadFailed.value = false;
  try {
    await show(await rpc.authorApplication.mine());
  } catch (error) {
    if (rpcErrorCode(error) === "UNAUTHENTICATED") await signIn();
    else loadFailed.value = true;
  }
}

async function send(event: FormSubmitEvent<v.InferOutput<typeof schema>>) {
  if (busy.value) return;
  const turnstileToken = turnstile.token.value;
  if (!turnstileToken) {
    notice.value = "Please complete the check above the button.";
    return;
  }
  busy.value = true;
  notice.value = null;
  const { publicName, teaches, sampleUrl } = event.data;
  try {
    await show(await rpc.authorApplication.submit({ publicName, teaches, ...(sampleUrl ? { sampleUrl } : {}), turnstileToken }));
    toast.add({ title: "Request sent" });
    void requestMeSummary();
  } catch (error) {
    // A token works once, so every refusal needs a new one. What was typed stays.
    turnstile.reset();
    const code = rpcErrorCode(error);
    if (code === "UNAUTHENTICATED") return await signIn();
    notice.value = authorsErrorMessage(code);
    // The account or the switch changed since the form showed: show what is true now.
    if (["APPLICATIONS_CLOSED", "EMAIL_NOT_VERIFIED", "APPLICATION_PENDING", "APPLICATION_WAIT", "ALREADY_AUTHOR", "USER_SUSPENDED", "FORBIDDEN"].includes(code)) await load();
  } finally {
    busy.value = false;
  }
}

async function withdraw() {
  const application = view.value?.application;
  if (!application || busy.value) return;
  const confirmed = await askConfirm({
    title: "Withdraw your request?",
    description: "The admin won't see it any more. You can send a new one.",
    confirmLabel: "Withdraw request",
    icon: "i-lucide-undo-2",
  });
  if (!confirmed) return;
  busy.value = true;
  notice.value = null;
  try {
    await show(await rpc.authorApplication.withdraw({ id: application.id, expectedVersion: application.version }));
    toast.add({ title: "Request withdrawn" });
    void requestMeSummary();
  } catch (error) {
    const code = rpcErrorCode(error);
    if (code === "UNAUTHENTICATED") return await signIn();
    notice.value = authorsErrorMessage(code);
    await load();
  } finally {
    busy.value = false;
  }
}

onMounted(load);
</script>

<template>
  <div class="space-y-4">
    <UAlert
      v-if="notice"
      color="error"
      variant="subtle"
      :title="notice"
      role="alert"
      data-testid="apply-notice"
    />

    <UAlert
      v-if="loadFailed"
      color="error"
      variant="subtle"
      title="Your request could not be loaded."
      :actions="[{ label: 'Try again', color: 'neutral', variant: 'outline', onClick: load }]"
    />

    <LoadingSkeleton
      v-else-if="!state"
      label="Loading your request"
    >
      <SkeletonPanel
        :fields="3"
        description
      />
    </LoadingSkeleton>

    <section
      v-else
      class="border border-default bg-default p-5"
      :data-testid="`apply-${state}`"
    >
      <template v-if="state === 'form'">
        <p class="text-sm text-muted">
          Tell us the name learners should see and what you want to teach. An admin reads every request. The
          answer shows on this page.
        </p>
        <UForm
          :schema="schema"
          :state="fields"
          class="mt-4 space-y-4"
          novalidate
          @submit="send"
        >
          <UFormField
            label="Public name"
            name="publicName"
            help="Shown on your courses and on their certificates' verify pages."
          >
            <UInput
              v-model="fields.publicName"
              :maxlength="PUBLIC_NAME_MAX"
              autocomplete="name"
              class="w-full"
            />
          </UFormField>
          <UFormField
            label="What will you teach?"
            name="teaches"
          >
            <AutoTextarea
              v-model="fields.teaches"
              :rows="4"
              :maxlength="TEACHES_MAX"
              class="w-full"
            />
          </UFormField>
          <UFormField
            label="Sample link (optional)"
            name="sampleUrl"
            help="A video, article or page that shows how you teach."
          >
            <UInput
              v-model="fields.sampleUrl"
              type="url"
              inputmode="url"
              placeholder="https://"
              :maxlength="SAMPLE_URL_MAX"
              class="w-full"
            />
          </UFormField>
          <div ref="turnstileElement" />
          <UAlert
            v-if="turnstile.failed.value"
            color="warning"
            variant="subtle"
            title="The check didn't load. Reload the page and try again."
          />
          <UButton
            type="submit"
            label="Send request"
            :loading="busy"
          />
        </UForm>
      </template>

      <template v-else-if="state === 'waiting' && view?.application">
        <h2 class="text-base font-semibold">
          Your request is waiting
        </h2>
        <p class="mt-1 text-sm text-muted">
          Sent {{ formatDay(view.application.createdAt) }}. An admin will read it. The answer shows on this page.
        </p>
        <dl class="mt-4 space-y-3 text-sm">
          <div>
            <dt class="text-2xs font-medium uppercase tracking-label text-muted">
              Public name
            </dt>
            <dd class="mt-1 break-words">
              {{ view.application.publicName }}
            </dd>
          </div>
          <div>
            <dt class="text-2xs font-medium uppercase tracking-label text-muted">
              What you'll teach
            </dt>
            <dd class="mt-1 whitespace-pre-line break-words">
              {{ view.application.teaches }}
            </dd>
          </div>
          <div v-if="view.application.sampleUrl">
            <dt class="text-2xs font-medium uppercase tracking-label text-muted">
              Sample link
            </dt>
            <dd class="mt-1 break-all">
              {{ view.application.sampleUrl }}
            </dd>
          </div>
        </dl>
        <UButton
          class="mt-5"
          color="neutral"
          variant="outline"
          label="Withdraw request"
          :loading="busy"
          data-testid="apply-withdraw"
          @click="withdraw"
        />
      </template>

      <template v-else-if="state === 'rejected' && view?.application">
        <h2 class="text-base font-semibold">
          Your request wasn't approved
        </h2>
        <p
          v-if="view.application.decisionReason"
          class="mt-2 whitespace-pre-line break-words text-sm"
          data-testid="apply-reason"
        >
          {{ view.application.decisionReason }}
        </p>
        <p
          v-if="view.reapplyAt !== null"
          class="mt-3 text-sm text-muted"
          data-testid="apply-again"
        >
          You can send a new request from {{ formatDay(view.reapplyAt) }}.
        </p>
      </template>

      <template v-else-if="state === 'revoked'">
        <h2 class="text-base font-semibold">
          You are no longer an author
        </h2>
        <p
          v-if="view?.revoked?.reason"
          class="mt-2 whitespace-pre-line break-words text-sm"
          data-testid="revoked-reason"
        >
          {{ view.revoked.reason }}
        </p>
        <p class="mt-3 text-sm text-muted">
          Your courses are kept but left the catalog. Learners who already started one can finish it. You can still learn here.
        </p>
      </template>

      <template v-else-if="state === 'closed'">
        <h2 class="text-base font-semibold">
          Applications are closed
        </h2>
        <p class="mt-1 text-sm text-muted">
          We aren't taking new authors right now.
        </p>
      </template>

      <template v-else-if="state === 'verify'">
        <h2 class="text-base font-semibold">
          Verify your email first
        </h2>
        <p class="mt-1 text-sm text-muted">
          Open the link we emailed you, then come back to this page.
        </p>
        <UButton
          class="mt-4"
          to="/verify-email?returnTo=/become-an-author"
          external
          label="Send the link again"
        />
      </template>

      <template v-else-if="state === 'author'">
        <h2 class="text-base font-semibold">
          You're already an author
        </h2>
        <p class="mt-1 text-sm text-muted">
          Start and edit your courses in the author area.
        </p>
        <UButton
          class="mt-4"
          to="/author"
          label="Open the author area"
        />
      </template>

      <p
        v-else
        class="text-sm"
      >
        You can't send a request from this account.
      </p>
    </section>
  </div>
</template>
