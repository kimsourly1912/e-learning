<script setup lang="ts">
// A course's status in the author area. Published is solid, draft is outline, unpublished is muted. The text is the
// status word itself.

defineProps<{ status: "draft" | "published" | "unpublished" }>();

const VARIANTS = { published: "solid", draft: "outline", unpublished: "subtle" } as const;
</script>

<template>
  <UBadge
    color="neutral"
    :variant="VARIANTS[status]"
    :label="status"
  />
</template>
