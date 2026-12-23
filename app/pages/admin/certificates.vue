<script setup lang="ts">
import { FixCertificateName } from "~/features/certificates";

definePageMeta({ layout: "admin", middleware: "signed-in" });
useSeoMeta({ title: "Certificates · Admin · E-learning", robots: "noindex" });
</script>

<template>
  <UContainer class="max-w-4xl">
    <AuthorPageHeader
      title="Certificates"
      description="Fix a typo in the name on a learner's certificate. The learner sends you their verify link."
    />
    <section class="border border-default bg-default p-5">
      <FixCertificateName />
    </section>
  </UContainer>
</template>
