<script setup lang="ts">
import type { MyCertificate } from "#shared/contracts/certificate";
import CertificateDownloadButton from "./CertificateDownloadButton.vue";
import { verifyPath } from "~/features/certificates/utils/certificate-link";
import { formatIssuedOn } from "~/features/certificates/utils/format";

// The learner's certificates on My learning, newest first (the server sorts). Each one has its PDF and the public
// verify link the learner can share.

defineProps<{ certificates: readonly MyCertificate[] }>();
</script>

<template>
  <p
    v-if="certificates.length === 0"
    class="mt-3 text-muted"
  >
    Finish a course to earn a certificate.
  </p>
  <ul
    v-else
    class="mt-3 grid gap-4 sm:grid-cols-2"
    data-testid="my-certificates"
  >
    <li
      v-for="certificate in certificates"
      :key="certificate.id"
      class="border border-default bg-default p-5"
      :data-testid="`my-certificate-${certificate.id}`"
    >
      <p class="text-base font-semibold">
        {{ certificate.courseTitle }}
      </p>
      <p class="mt-1 text-sm text-muted">
        {{ certificate.fullName }} · {{ formatIssuedOn(certificate.issuedAt) }}
      </p>
      <div class="mt-4 flex flex-wrap items-center gap-3">
        <CertificateDownloadButton :certificate-id="certificate.id" />
        <NuxtLink
          :to="verifyPath(certificate.id)"
          class="text-sm font-medium underline underline-offset-2"
          data-testid="certificate-verify-link"
        >
          Verify link
        </NuxtLink>
      </div>
    </li>
  </ul>
</template>
