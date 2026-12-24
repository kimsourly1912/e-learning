<script setup lang="ts">
import AccountList from "./AccountList.vue";
import ApplicationList from "./ApplicationList.vue";
import GrantAuthorForm from "./GrantAuthorForm.vue";

// Authors and requests to become one, in two tabs, and making an author by email. The tab is in the address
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

// The form waits for an admin's answer: a refused account is shown none.
const allowed = ref(false);
const list = useTemplateRef<{ load: () => Promise<void> }>("list");
</script>

<template>
  <PageTabs
    :model-value="view"
    :items="TABS"
    @update:model-value="setView"
  />
  <div class="mt-6 grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
    <div class="min-w-0">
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
    <section
      v-if="allowed"
      class="border border-default bg-default p-5"
      aria-labelledby="grant-heading"
    >
      <h2
        id="grant-heading"
        class="text-base font-semibold"
      >
        Make an author
      </h2>
      <p class="mt-1 text-sm text-muted">
        For someone you already know: no request needed. Their account needs a verified email.
      </p>
      <!-- A box of its own: the form has two roots, so a class on it would be dropped. -->
      <div class="mt-4">
        <GrantAuthorForm @granted="list?.load()" />
      </div>
    </section>
  </div>
</template>
