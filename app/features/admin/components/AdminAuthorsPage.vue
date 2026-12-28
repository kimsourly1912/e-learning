<script setup lang="ts">
import AccountList from "./AccountList.vue";
import ApplicationList from "./ApplicationList.vue";
import GrantAuthorForm from "./GrantAuthorForm.vue";

// Authors and requests to become one, in two tabs, and a dialog to make an author by email. The tab is in the address
// (?view=requests), so Back works, and only the open tab's list is mounted. The server decides who is an admin.

const route = useRoute();
const router = useRouter();

const TABS = [
  { label: "All authors", value: "all" },
  { label: "Requests", value: "requests" },
];
const view = computed(() => (route.query.view === "requests" ? "requests" : "all"));

/** Both lists use the search and the page, so another tab starts without them. */
function setView(value: string) {
  if (value !== view.value) void router.push({ query: { view: value === "requests" ? "requests" : undefined } });
}

// The button waits for an admin's answer: a refused account is shown none.
const allowed = ref(false);
const list = useTemplateRef<{ load: () => Promise<void> }>("list");

const granting = ref(false);
function onGranted() {
  granting.value = false;
  void list.value?.load();
}
</script>

<template>
  <div>
    <AuthorPageHeader
      compact
      title="Authors"
      description="Who was made an author, and who asks to be one."
    >
      <template #actions>
        <UButton
          v-if="allowed"
          size="sm"
          icon="i-lucide-plus"
          label="Make an author"
          data-testid="grant-open"
          @click="granting = true"
        />
      </template>
    </AuthorPageHeader>
    <PageTabs
      :model-value="view"
      :items="TABS"
      @update:model-value="setView"
    />
    <div class="mt-4">
      <ApplicationList
        v-if="view === 'requests'"
        ref="list"
        @loaded="allowed = true"
      />
      <AccountList
        v-else
        ref="list"
        kind="authors"
        filter="author"
        @loaded="allowed = true"
      />
    </div>
    <UModal
      v-model:open="granting"
      title="Make an author"
      description="For someone you already know: no request needed. Their account needs a verified email."
    >
      <template #body>
        <GrantAuthorForm @granted="onGranted" />
      </template>
    </UModal>
  </div>
</template>
