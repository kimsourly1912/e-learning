<script setup lang="ts">
import type { MyCertificate } from "#shared/contracts/certificate";
import CertificateDownloadButton from "./CertificateDownloadButton.vue";
import { verifyPath } from "./certificate-link";
import { formatIssuedOn } from "./format";

// The learner's certificates on My learning, newest first (the server sorts). Each one has its PDF and the public
// verify link the learner can share.

defineProps<{ certificates: readonly MyCertificate[] }>();
</script>

<template>
  <p
    v-if="certificates.length === 0"
    class="mt-3 text-muted"
  >
    Pass a course's final exam to earn a certificate.
  </p>
  <ul
    v-else
    class="mt-4 grid gap-4 sm:grid-cols-2"
    data-testid="my-certificates"
  >
    <li
      v-for="certificate in certificates"
      :key="certificate.id"
      class="rounded-lg border border-default p-4"
      :data-testid="`my-certificate-${certificate.id}`"
    >
      <p class="font-medium">
        {{ certificate.courseTitle }}
      </p>
      <p class="mt-1 text-sm text-muted">
        {{ certificate.fullName }} · {{ formatIssuedOn(certificate.issuedAt) }}
      </p>
      <div class="mt-4 flex flex-wrap items-center gap-3">
        <CertificateDownloadButton :certificate-id="certificate.id" />
        <NuxtLink
          :to="verifyPath(certificate.id)"
          class="text-sm text-primary hover:underline"
          data-testid="certificate-verify-link"
        >
          Verify link
        </NuxtLink>
      </div>
    </li>
  </ul>
</template>
