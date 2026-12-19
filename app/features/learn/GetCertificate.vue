<script setup lang="ts">
import type { CertificateClaimState } from "#shared/exams";
import { verifyPath } from "~/features/certificates";
import { rpcErrorCode, useRpc } from "~/utils/rpc";
import CertificateNameForm from "./CertificateNameForm.vue";

// Get certificate, for a course with the final exam off (M21, decision 0057): the panel in the course page's aside.
// The server worked out the state (`me.summary`) and decides everything again on the press (`certificate.claim`):
// the lessons, the name, the verified email and that the exam is still off. A double press, or a press in a second
// tab, gets the same certificate back, so the panel shows it either way. The parent asks for a fresh summary on
// `changed` (a name saved, a refused press, a new certificate).

const props = defineProps<{
  courseId: string;
  state: CertificateClaimState;
  certificateId: string | null;
  /** Lessons not done yet, for the locked state. */
  lessonsLeft: number;
}>();
const emit = defineEmits<{ changed: [] }>();

const rpc = useRpc();
const claiming = ref(false);
const claimError = ref<string | null>(null);
/** The certificate this press got, shown at once while the summary is on its way. */
const earnedId = ref<string | null>(null);

const issuedId = computed(() => earnedId.value ?? (props.state === "issued" ? props.certificateId : null));

const CLAIM_MESSAGES: Record<string, string> = {
  CERTIFICATE_LESSONS_LEFT: "You have lessons left to finish first.",
  CERTIFICATE_NAME_REQUIRED: "Type your full name for the certificate first.",
  EMAIL_NOT_VERIFIED: "Verify your email first. Open the link we sent you, or send a new one from Settings.",
  CERTIFICATE_NEEDS_EXAM: "The author turned on a final exam for this course. Pass it to get the certificate.",
  COURSE_NOT_FOUND: "This course is no longer available.",
  UNAUTHENTICATED: "Your session ended. Sign in again.",
  RATE_LIMITED: "Too many requests. Wait a minute and try again.",
};

async function claim() {
  if (claiming.value) return;
  claiming.value = true;
  claimError.value = null;
  try {
    const certificate = await rpc.certificate.claim({ courseId: props.courseId });
    earnedId.value = certificate.id;
  } catch (caught) {
    const code = rpcErrorCode(caught);
    claimError.value = CLAIM_MESSAGES[code] ?? "Couldn't get the certificate. Please try again.";
  } finally {
    claiming.value = false;
    emit("changed");
  }
}
</script>

<template>
  <section
    class="mt-4 border-t border-default pt-4"
    aria-labelledby="get-certificate-title"
    data-testid="get-certificate"
    :data-state="issuedId ? 'issued' : state"
  >
    <h2
      id="get-certificate-title"
      class="text-sm font-semibold"
    >
      Certificate
    </h2>

    <div
      v-if="issuedId"
      class="mt-2 space-y-2"
    >
      <p class="flex items-center gap-2 text-sm">
        <UIcon
          name="i-lucide-award"
          class="size-5 shrink-0 text-primary"
        />
        You earned the certificate.
      </p>
      <NuxtLink
        :to="verifyPath(issuedId)"
        class="text-sm text-primary hover:underline"
        data-testid="certificate-verify-link"
      >
        View and share the certificate
      </NuxtLink>
    </div>

    <p
      v-else-if="state === 'locked'"
      class="mt-2 text-sm text-muted"
      data-testid="get-certificate-locked"
    >
      Finish {{ lessonsLeft === 1 ? "the last lesson" : `the last ${lessonsLeft} lessons` }} to get your certificate.
    </p>

    <div
      v-else-if="state === 'needs_name'"
      class="mt-2 space-y-3"
    >
      <p class="text-sm text-muted">
        You finished every lesson. Type the name to print on your certificate.
      </p>
      <CertificateNameForm
        :current="null"
        @saved="emit('changed')"
      />
    </div>

    <div
      v-else-if="state === 'verify_email'"
      class="mt-2 space-y-3"
    >
      <UAlert
        color="warning"
        variant="subtle"
        icon="i-lucide-mail"
        title="Verify your email to get the certificate."
        description="Open the link we sent you (or send a new one from Settings), then come back to this page."
        data-testid="get-certificate-verify-email"
      />
      <UButton
        color="neutral"
        variant="outline"
        label="I verified my email"
        @click="emit('changed')"
      />
    </div>

    <div
      v-else
      class="mt-2 space-y-3"
    >
      <p class="text-sm text-muted">
        You finished every lesson. Your certificate is ready.
      </p>
      <UButton
        block
        icon="i-lucide-award"
        label="Get certificate"
        :loading="claiming"
        data-testid="get-certificate-button"
        @click="claim"
      />
    </div>

    <p
      v-if="claimError"
      class="mt-3 text-sm text-error"
      role="alert"
      data-testid="get-certificate-error"
    >
      {{ claimError }}
    </p>
  </section>
</template>
