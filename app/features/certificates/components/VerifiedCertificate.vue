<script setup lang="ts">
import { courseHref } from "#shared/utils/lesson-pages";
import type { CertificateVerifyView } from "#shared/contracts/certificate";
import { formatIssuedOn } from "~/features/certificates/utils/format";

// What anyone with the link sees: status, name, course and date, and the line that invites a visitor to earn their own.
// Nothing else about the learner is on the page (spec "Certificates").

const props = defineProps<{ certificate: CertificateVerifyView }>();

// How it was earned (M21): the exam, or finishing every lesson. Said on the page so a reader can tell them apart.
const earnedFor = computed(() => (props.certificate.earnedBy === "lessons" ? "for completing every lesson of" : "for passing the final exam of"));
// A course the admin took down (M28) is not linked to.
const courseLink = computed(() => (props.certificate.courseId && !props.certificate.courseTakenDown ? courseHref(props.certificate.courseId) : "/courses"));
</script>

<template>
  <div
    class="border border-default bg-default p-8 text-center"
    data-testid="verify-valid"
  >
    <UBadge
      color="success"
      variant="subtle"
      size="lg"
      class="justify-center"
      icon="i-lucide-circle-check"
      label="Valid"
      data-testid="verify-status"
    />
    <p class="mt-6 text-2xs font-medium uppercase tracking-label text-muted">
      This certificate was awarded to
    </p>
    <h1
      class="mt-1 text-3xl font-semibold tracking-tight"
      data-testid="verify-name"
    >
      {{ certificate.fullName }}
    </h1>
    <p
      class="mt-6 text-2xs font-medium uppercase tracking-label text-muted"
      data-testid="verify-earned-by"
    >
      {{ earnedFor }}
    </p>
    <p
      class="mt-1 text-xl font-medium"
      data-testid="verify-course"
    >
      {{ certificate.courseTitle }}
    </p>
    <p
      v-if="certificate.authorName"
      class="mt-1 text-sm text-muted break-words"
      data-testid="verify-author"
    >
      A course by {{ certificate.authorName }}
    </p>
    <p
      v-if="certificate.courseTakenDown"
      class="mt-1 text-sm text-muted"
      data-testid="verify-taken-down"
    >
      This course is no longer offered
    </p>
    <p
      class="mt-6 border-t border-default pt-4 text-sm tabular-nums text-muted"
      data-testid="verify-date"
    >
      Issued on {{ formatIssuedOn(certificate.issuedAt) }}
    </p>
    <UButton
      class="mt-8"
      :to="courseLink"
      icon="i-lucide-award"
      label="Earn your own certificate"
      data-testid="verify-earn"
    />
  </div>
</template>
