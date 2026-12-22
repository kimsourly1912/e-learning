<script setup lang="ts">
import type { FormSubmitEvent } from "@nuxt/ui";
import * as v from "valibot";
import { userCodeSchema } from "#shared/device-grants";
import { NEW_DRAFT, useApproval } from "~/features/device-grants/composables/useApproval";
import { agoText } from "~/features/device-grants/utils/ago";
import { lossText } from "~/features/device-grants/utils/messages";

// The Allow page (M26, decision 0066): an author compares the code their AI showed them, says what it may save, then
// presses Allow or Deny. Course titles and every answer are shown as text only.

const {
  accountPending,
  allow,
  busy,
  canApply,
  choice,
  choose,
  course,
  courseLoading,
  courses,
  coursesFailed,
  deny,
  form,
  grant,
  loadCourse,
  loadCourses,
  notice,
  step,
  submitCode,
} = useApproval();

const schema = v.object({ userCode: userCodeSchema });
const submit = (event: FormSubmitEvent<v.InferOutput<typeof schema>>) => submitCode(event.data.userCode);

const STATUS_LABELS = { draft: "Draft", published: "Published", unpublished: "Unpublished" } as const;
const targets = computed(() => [
  { label: "New draft", value: NEW_DRAFT },
  ...courses.value.map((item) => ({ label: `${item.title} (${STATUS_LABELS[item.status]})`, value: item.id })),
]);
const ready = computed(() => choice.value === NEW_DRAFT || course.value !== null);

const now = ref(Date.now());
const askedAgo = computed(() => (grant.value ? agoText({ at: grant.value.createdAt, now: now.value }) : ""));
let clock: ReturnType<typeof setInterval> | undefined;
onMounted(() => {
  clock = setInterval(() => (now.value = Date.now()), 15_000);
});
onBeforeUnmount(() => clearInterval(clock));
watch(grant, () => (now.value = Date.now()));
</script>

<template>
  <UContainer class="max-w-xl">
    <h1 class="mb-6 text-3xl font-semibold tracking-tight">
      Allow your AI
    </h1>

    <div class="space-y-4">
      <UAlert
        v-if="notice"
        color="error"
        variant="subtle"
        :title="notice"
        role="alert"
        data-testid="approve-notice"
      />

      <section
        v-if="step === 'enter'"
        class="border border-default bg-default p-5"
      >
        <UForm
          :schema="schema"
          :state="form"
          class="space-y-4"
          @submit="submit"
        >
          <UFormField
            label="Code"
            name="userCode"
            help="The 8 letters your AI showed you, like KQTM-RTXP."
          >
            <UInput
              v-model="form.userCode"
              maxlength="32"
              autocomplete="off"
              autocapitalize="characters"
              spellcheck="false"
              class="w-full"
            />
          </UFormField>
          <UButton
            type="submit"
            label="Continue"
          />
        </UForm>
      </section>

      <LoadingSkeleton
        v-else-if="step === 'loading'"
        label="Checking the code"
      >
        <SkeletonPanel
          :fields="2"
          description
        />
      </LoadingSkeleton>

      <section
        v-else-if="step === 'choose' && grant"
        class="space-y-5 border border-default bg-default p-5"
        data-testid="approve-choose"
      >
        <div>
          <p class="text-2xs font-medium uppercase tracking-label text-muted">
            Code
          </p>
          <p
            class="mt-1 font-mono text-3xl font-semibold tracking-widest text-highlighted"
            data-testid="approve-code"
          >
            {{ grant.userCode }}
          </p>
          <p
            class="mt-1 text-xs text-muted"
            data-testid="approve-asked"
          >
            Asked for {{ askedAgo }}.
          </p>
        </div>

        <UAlert
          color="warning"
          variant="subtle"
          icon="i-lucide-triangle-alert"
          title="Only allow a code your own AI just showed you. If someone sent you this link, press Deny."
        />

        <UFormField label="What may the AI save?">
          <USelect
            :model-value="choice"
            :items="targets"
            :disabled="busy !== null"
            class="w-full"
            data-testid="approve-target"
            @update:model-value="choose"
          />
        </UFormField>

        <UAlert
          v-if="coursesFailed"
          color="error"
          variant="subtle"
          title="Your courses could not be loaded. You can still save a new draft."
          :actions="[{ label: 'Try again', color: 'neutral', variant: 'outline', onClick: loadCourses }]"
        />

        <p
          v-if="courseLoading"
          class="text-sm text-muted"
          role="status"
        >
          Checking the course…
        </p>
        <p
          v-else-if="course"
          class="text-sm"
          data-testid="approve-loss"
        >
          {{ lossText(course.status) }}
        </p>
        <UButton
          v-else-if="choice !== NEW_DRAFT"
          color="neutral"
          variant="outline"
          size="sm"
          label="Load the course again"
          @click="loadCourse(choice)"
        />

        <div class="flex flex-wrap gap-2">
          <UButton
            label="Allow"
            :loading="busy === 'allow'"
            :disabled="busy !== null || !ready"
            data-testid="approve-allow"
            @click="allow"
          />
          <UButton
            label="Deny"
            color="neutral"
            variant="outline"
            :loading="busy === 'deny'"
            :disabled="busy !== null"
            data-testid="approve-deny"
            @click="deny"
          />
        </div>
      </section>

      <UAlert
        v-else-if="step === 'allowed'"
        color="success"
        variant="subtle"
        title="Allowed. Go back to your AI. It has 15 minutes to send the course."
        role="status"
        data-testid="approve-allowed"
      />

      <UAlert
        v-else-if="step === 'denied'"
        color="neutral"
        variant="subtle"
        title="Denied. Nothing will be saved."
        role="status"
        data-testid="approve-denied"
      />

      <section
        v-else-if="step === 'notAuthor'"
        class="border border-default bg-default p-5"
        data-testid="approve-not-author"
      >
        <h2 class="text-base font-semibold">
          You need an author account
        </h2>
        <template v-if="!accountPending">
          <template v-if="canApply">
            <p class="mt-1 text-sm text-muted">
              Only an author can allow an AI to save a course.
            </p>
            <UButton
              class="mt-4"
              to="/become-an-author"
              external
              label="Apply to be an author"
              data-testid="approve-apply"
            />
          </template>
          <p
            v-else
            class="mt-1 text-sm text-muted"
          >
            Only an author can allow an AI to save a course. Ask the site's admin to make you one.
          </p>
        </template>
      </section>
    </div>
  </UContainer>
</template>
