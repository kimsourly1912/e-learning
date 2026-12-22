<script setup lang="ts">
import { VerifiedCertificate } from "~/features/certificates";
import { rpcErrorCode, useRpc } from "~/utils/rpc";

// A certificate's public verify page (plan M11): server-rendered, cached briefly, for anyone with the link. It shows
// the learner's full name, so it is kept out of search engines (meta robots here, X-Robots-Tag in nuxt.config
// routeRules): the owner's decision, Dec 12, 2026. Learners can still share the link.
// An unknown, mistyped or deleted certificate is one answer: status 404 and "Certificate not found".

definePageMeta({ layout: "public" });

const route = useRoute();
const rpc = useRpc();
const id = computed(() => String(route.params.id ?? ""));

const { data: certificate, error } = await useAsyncData(
  () => `certificate:${id.value}`,
  async () => {
    try {
      return await rpc.certificate.verify({ certificateId: id.value });
    } catch (caught) {
      if (["CERTIFICATE_NOT_FOUND", "VALIDATION_FAILED"].includes(rpcErrorCode(caught))) return null;
      throw caught;
    }
  },
);
if (error.value) throw createError({ statusCode: 500, statusMessage: "Something went wrong", fatal: import.meta.client });
// Nuxt's own composables (Nuxt 4 runs on h3 v2), set while rendering on the server. The 404 is not cached: the route
// rule's one-minute cache is for the valid page only.
const cacheControl = useResponseHeader("cache-control");
if (!certificate.value) {
  setResponseStatus(404, "Certificate not found");
  cacheControl.value = "no-store";
}

useSeoMeta({
  title: () => (certificate.value ? "Certificate · E-learning" : "Certificate not found · E-learning"),
  robots: "noindex",
});
</script>

<template>
  <UContainer class="max-w-xl">
    <VerifiedCertificate
      v-if="certificate"
      :certificate="certificate"
    />
    <div
      v-else
      class="border border-default bg-default p-8 text-center"
      data-testid="verify-missing"
    >
      <h1 class="text-3xl font-semibold tracking-tight">
        Certificate not found
      </h1>
      <p class="mt-3 text-muted">
        We have no certificate with this id. Check the link, or ask the person who sent it.
      </p>
      <UButton
        class="mt-6"
        to="/courses"
        color="neutral"
        variant="outline"
        label="Browse the courses"
      />
    </div>
  </UContainer>
</template>
