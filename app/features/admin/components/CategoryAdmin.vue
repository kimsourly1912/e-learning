<script setup lang="ts">
import { rpcErrorCode, useRpc } from "~/utils/rpc";
import CategoryManager from "./CategoryManager.vue";
import { ADMIN_ONLY, adminErrorMessage } from "~/features/admin/utils/messages";

// Categories are the admin's (M27). Every signed-in account may read the list, so this asks an admin-only call first:
// its 403 is what tells a signed-in visitor apart. Every change is checked by the server again.

const route = useRoute();
const access = ref<"checking" | "admin" | "blocked" | "failed">("checking");
const problem = ref<string | null>(null);

async function check() {
  access.value = "checking";
  try {
    await useRpc().admin.application.list({});
    access.value = "admin";
  } catch (error) {
    const code = rpcErrorCode(error);
    if (code === "UNAUTHENTICATED") await navigateTo({ path: "/sign-in", query: { returnTo: route.fullPath } });
    else if (code === "FORBIDDEN") access.value = "blocked";
    else {
      problem.value = adminErrorMessage(code);
      access.value = "failed";
    }
  }
}

onMounted(check);
</script>

<template>
  <UAlert
    v-if="access === 'blocked'"
    color="warning"
    variant="subtle"
    :title="ADMIN_ONLY"
    data-testid="admin-only"
  />
  <UAlert
    v-else-if="access === 'failed'"
    color="error"
    variant="subtle"
    :title="problem ?? ''"
    :actions="[{ label: 'Try again', color: 'neutral', variant: 'outline', onClick: check }]"
  />
  <LoadingSkeleton
    v-else-if="access === 'checking'"
    label="Loading categories"
  >
    <SkeletonRows :rows="3" />
  </LoadingSkeleton>
  <CategoryManager v-else />
</template>
