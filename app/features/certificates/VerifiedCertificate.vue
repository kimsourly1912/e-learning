<script setup lang="ts">
import type { CertificateVerifyView } from "#shared/contracts/certificate";
import { formatIssuedOn } from "./format";

// What anyone with the link sees: status, name, course and date, and the line that invites a visitor to earn their own.
// Nothing else about the learner is on the page (spec "Certificates").

const props = defineProps<{ certificate: CertificateVerifyView }>();

const courseLink = computed(() => (props.certificate.courseSlug ? `/courses/${props.certificate.courseSlug}` : "/courses"));
</script>

<template>
  <div data-testid="verify-valid">
    <UBadge
      color="success"
      variant="subtle"
      size="lg"
      icon="i-lucide-circle-check"
      label="Valid"
      data-testid="verify-status"
    />
    <p class="mt-6 text-sm text-muted">
      This certificate was awarded to
    </p>
    <h1
      class="mt-1 text-3xl font-semibold"
      data-testid="verify-name"
    >
      {{ certificate.fullName }}
    </h1>
    <p class="mt-4 text-sm text-muted">
      for passing the final exam of
    </p>
    <p
      class="mt-1 text-xl"
      data-testid="verify-course"
    >
      {{ certificate.courseTitle }}
    </p>
    <p
      class="mt-4 text-sm text-muted"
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
