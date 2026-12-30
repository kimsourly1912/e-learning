<script setup lang="ts">
import type { DropdownMenuItem } from "@nuxt/ui";
import type { AdminCategoryItem } from "#shared/contracts/category";
import CategoryDialog from "./CategoryDialog.vue";
import CategorySortDialog from "./CategorySortDialog.vue";
import { ADMIN_ONLY, adminErrorMessage } from "~/features/admin/utils/messages";
import { useAuthorErrors } from "~/features/authoring";
import { useConfirm } from "~/utils/confirm";
import { rpcErrorCode, useRpc } from "~/utils/rpc";

// The categories as cards, in the order learners see them. Sort opens a dialog that moves them and saves the whole order at
// once. Adding and editing share another dialog.

const rpc = useRpc();
const route = useRoute();
const toast = useToast();
const askConfirm = useConfirm();
const { messageFor, report } = useAuthorErrors();

const GRID = "grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4";

/** Null until the first list arrives. */
const categories = ref<AdminCategoryItem[] | null>(null);
const blocked = ref(false);
const problem = ref<string | null>(null);
/** One write at a time. */
const busy = ref(false);
const sorting = ref(false);
const dialog = ref<{ category: AdminCategoryItem | null } | null>(null);
/** The highest number and not the count: deleting one leaves a gap. */
const nextOrder = computed(() => Math.min(10_000, Math.max(-1, ...(categories.value ?? []).map((category) => category.sortOrder)) + 1));

async function load() {
  problem.value = null;
  try {
    categories.value = await rpc.admin.category.list();
  } catch (error) {
    const code = rpcErrorCode(error);
    if (code === "UNAUTHENTICATED") await navigateTo({ path: "/sign-in", query: { returnTo: route.fullPath } });
    else if (code === "FORBIDDEN") blocked.value = true;
    else problem.value = adminErrorMessage(code);
  }
}
onMounted(load);

async function remove(category: AdminCategoryItem) {
  if (busy.value) return;
  const confirmed = await askConfirm({
    title: "Delete this category?",
    description: `No course uses “${category.name}”. It will be removed from the list.`,
    confirmLabel: "Delete category",
  });
  if (!confirmed) return;
  busy.value = true;
  try {
    await rpc.category.delete({ id: category.id, expectedVersion: category.version });
    toast.add({ title: "Category deleted" });
  } catch (error) {
    if (rpcErrorCode(error) === "UNAUTHENTICATED") await report(error);
    else toast.add({ title: messageFor(error), color: "error" });
  } finally {
    await load();
    busy.value = false;
  }
}

function menuOf(category: AdminCategoryItem): DropdownMenuItem[][] {
  const used = category.courseCount > 0;
  return [
    [
      { label: "Edit", icon: "i-lucide-pencil", onSelect: () => { dialog.value = { category }; } },
      { label: "View in catalog", icon: "i-lucide-external-link", to: `/courses?category=${category.slug}`, target: "_blank" },
    ],
    // The server refuses it too (CATEGORY_IN_USE).
    [{
      label: used ? "Delete (move its courses first)" : "Delete",
      icon: "i-lucide-trash-2",
      color: "error",
      disabled: used,
      onSelect: () => { void remove(category); },
    }],
  ];
}

function onSorted(latest: AdminCategoryItem[]) {
  categories.value = latest;
  sorting.value = false;
  toast.add({ title: "Order saved" });
}

async function onSaved() {
  dialog.value = null;
  await load();
}

/** Someone changed the category in the dialog: it gets the latest one, and closes if it is gone. */
async function onStale() {
  await load();
  const open = dialog.value?.category;
  if (!open) return;
  const latest = categories.value?.find((category) => category.id === open.id);
  dialog.value = latest ? { category: latest } : null;
  if (!latest) toast.add({ title: "That category was deleted meanwhile.", color: "warning" });
}
</script>

<template>
  <UAlert
    v-if="blocked"
    color="warning"
    variant="subtle"
    :title="ADMIN_ONLY"
    data-testid="admin-only"
  />
  <div v-else>
    <UAlert
      v-if="problem"
      class="mb-3"
      color="error"
      variant="subtle"
      :title="problem"
      :actions="[{ label: 'Try again', color: 'neutral', variant: 'outline', onClick: load }]"
    />
    <LoadingSkeleton
      v-if="!categories && !problem"
      label="Loading categories"
    >
      <div :class="GRID">
        <div
          v-for="card in 4"
          :key="card"
          class="flex min-h-32 flex-col justify-between border border-default bg-default p-4"
        >
          <USkeleton class="h-4 w-3/4 motion-reduce:animate-none" />
          <USkeleton class="h-7 w-1/3 motion-reduce:animate-none" />
        </div>
      </div>
    </LoadingSkeleton>

    <div
      v-else-if="categories?.length === 0"
      class="flex flex-col items-center gap-3 border border-dashed border-default bg-default px-6 py-10 text-center"
      data-testid="category-empty"
    >
      <AdminEmptyIllustration scene="categories" />
      <p class="text-muted">
        No categories yet. A course needs one before it can be published.
      </p>
      <UButton
        icon="i-lucide-plus"
        label="Add category"
        @click="dialog = { category: null }"
      />
    </div>

    <template v-else-if="categories">
      <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p class="text-xs text-muted tabular-nums">
          {{ categories.length }} {{ categories.length === 1 ? "category" : "categories, in the order learners see them" }}
        </p>
        <div class="flex gap-2">
          <UButton
            v-if="categories.length > 1"
            color="neutral"
            variant="outline"
            icon="i-lucide-arrow-up-down"
            label="Sort"
            data-testid="category-sort-open"
            :disabled="busy"
            @click="sorting = true"
          />
          <UButton
            icon="i-lucide-plus"
            label="Add category"
            data-testid="category-add"
            @click="dialog = { category: null }"
          />
        </div>
      </div>
      <ol
        :class="GRID"
        aria-label="Categories"
      >
        <li
          v-for="category in categories"
          :key="category.id"
          class="flex min-h-32 flex-col justify-between gap-4 border border-default bg-default p-3 transition-colors sm:p-4 hover:border-accented hover:bg-elevated/50"
          data-testid="category-card"
        >
          <div class="flex items-start justify-between gap-1">
            <h2 class="min-w-0 text-sm font-semibold wrap-anywhere sm:text-base">
              {{ category.name }}
            </h2>
            <UDropdownMenu
              :items="menuOf(category)"
              :content="{ align: 'end' }"
            >
              <UButton
                class="-me-2 -mt-1 shrink-0"
                size="sm"
                color="neutral"
                variant="ghost"
                icon="i-lucide-ellipsis-vertical"
                :aria-label="`Actions for ${category.name}`"
                :disabled="busy"
              />
            </UDropdownMenu>
          </div>
          <p class="flex items-baseline gap-1.5 text-sm text-muted">
            <span
              class="text-2xl font-semibold tabular-nums"
              :class="category.courseCount > 0 ? 'text-highlighted' : ''"
            >{{ category.courseCount }}</span>
            {{ category.courseCount === 1 ? "course" : "courses" }}
          </p>
        </li>
      </ol>
    </template>

    <CategorySortDialog
      v-if="sorting && categories"
      :categories="categories"
      @close="sorting = false"
      @saved="onSorted"
      @stale="load"
    />
    <CategoryDialog
      v-if="dialog"
      :category="dialog.category"
      :next-order="nextOrder"
      @close="dialog = null"
      @saved="onSaved"
      @stale="onStale"
    />
  </div>
</template>
