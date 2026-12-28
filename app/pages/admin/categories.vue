<script setup lang="ts">
import { CategoryAdmin } from "~/features/admin";

definePageMeta({ layout: "admin", middleware: "signed-in" });
useSeoMeta({ title: "Categories · Admin · E-learning", robots: "noindex" });
</script>

<template>
  <div>
    <AuthorPageHeader
      compact
      title="Categories"
      description="Group courses in the catalog. The order number sets where each category shows."
    />
    <CategoryAdmin />
  </div>
</template>
