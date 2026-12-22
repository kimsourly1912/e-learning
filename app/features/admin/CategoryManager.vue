<script setup lang="ts">
import type { FormSubmitEvent } from "@nuxt/ui";
import * as v from "valibot";
import type { CategoryView } from "#shared/contracts/category";
import { categoryNameSchema, slugFromTitle, slugSchema, sortOrderSchema } from "#shared/courses";
import { useConfirm } from "~/utils/confirm";
import { useRpc } from "~/utils/rpc";
import { useAuthorErrors } from "~/features/authoring";

// Categories: add, rename, reorder by number, delete. Each save sends the version it loaded.

const emit = defineEmits<{ changed: [categories: CategoryView[]] }>();
const { report } = useAuthorErrors();
const toast = useToast();
const askConfirm = useConfirm();

const createSchema = v.object({ name: categoryNameSchema, slug: slugSchema });
const editSchema = v.object({ name: categoryNameSchema, slug: slugSchema, sortOrder: sortOrderSchema });

const categories = ref<CategoryView[]>([]);
const state = reactive({ name: "", slug: "" });
const createForm = useTemplateRef("createForm");
const slugEdited = ref(false);
// The add form says nothing until Add is pressed; after a failed try each field rechecks as it is typed in.
const addTried = ref(false);
// One write at a time; adding, saving and deleting each show their own spinner.
const pending = ref<"create" | "save" | `delete:${string}` | null>(null);
// False until the first list arrives, so the box shows placeholder rows, not "No categories yet".
const loaded = ref(false);
// The list could not be read: show a retry, not an empty list.
const loadFailed = ref(false);
const editing = ref<{ id: string; name: string; slug: string; sortOrder: number; version: number } | null>(null);

watch(
  () => state.name,
  (value) => {
    if (slugEdited.value) return;
    state.slug = slugFromTitle(value);
    // The slug changed without an input event of its own, so recheck it here.
    if (addTried.value) void createForm.value?.validate({ name: "slug", silent: true });
  },
);

async function load() {
  try {
    categories.value = await useRpc().category.list();
    loadFailed.value = false;
    emit("changed", categories.value);
  } catch (error) {
    if (!loaded.value) loadFailed.value = true;
    await report(error);
  } finally {
    loaded.value = true;
  }
}

async function retry() {
  loaded.value = false;
  loadFailed.value = false;
  await load();
}

async function create(event: FormSubmitEvent<v.InferOutput<typeof createSchema>>) {
  pending.value = "create";
  try {
    await useRpc().category.create({ ...event.data, sortOrder: categories.value.length });
    state.name = "";
    state.slug = "";
    slugEdited.value = false;
    addTried.value = false;
    createForm.value?.clear();
    toast.add({ title: "Category added" });
    await load();
  } catch (error) {
    await report(error);
  } finally {
    pending.value = null;
  }
}

function startEdit(category: CategoryView) {
  editing.value = { ...category };
}

async function saveEdit(event: FormSubmitEvent<v.InferOutput<typeof editSchema>>) {
  if (!editing.value) return;
  pending.value = "save";
  try {
    const { id, version } = editing.value;
    await useRpc().category.update({ id, expectedVersion: version, ...event.data });
    editing.value = null;
    toast.add({ title: "Category saved" });
  } catch (error) {
    await report(error);
  } finally {
    pending.value = null;
    await load();
  }
}

async function remove(category: CategoryView) {
  const confirmed = await askConfirm({
    title: "Delete this category?",
    description: `"${category.name}" will be removed from the category list.`,
    confirmLabel: "Delete category",
  });
  if (!confirmed) return;
  pending.value = `delete:${category.id}`;
  try {
    await useRpc().category.delete({ id: category.id, expectedVersion: category.version });
    if (editing.value?.id === category.id) editing.value = null;
    toast.add({ title: "Category deleted" });
  } catch (error) {
    await report(error);
  } finally {
    pending.value = null;
    await load();
  }
}

onMounted(load);
</script>

<template>
  <div class="@container space-y-4">
    <LoadingSkeleton
      v-if="!loaded"
      label="Loading categories"
      class="divide-y divide-default border border-default bg-default"
      data-testid="categories-loading"
    >
      <div
        v-for="row in 3"
        :key="row"
        class="flex items-start gap-3 p-3"
      >
        <div class="min-w-0 flex-1 space-y-2">
          <USkeleton class="h-4 w-2/5 motion-reduce:animate-none" />
          <USkeleton class="h-3 w-3/5 motion-reduce:animate-none" />
        </div>
        <USkeleton class="size-7 motion-reduce:animate-none" />
        <USkeleton class="size-7 motion-reduce:animate-none" />
      </div>
    </LoadingSkeleton>

    <UAlert
      v-else-if="loadFailed"
      color="error"
      variant="subtle"
      icon="i-lucide-circle-alert"
      title="Categories could not be loaded."
      :actions="[{ label: 'Try again', color: 'neutral', variant: 'outline', onClick: retry }]"
    />

    <div
      v-else-if="categories.length === 0"
      class="flex flex-col items-center gap-1 border border-dashed border-default bg-default px-4 py-6 text-center"
    >
      <UIcon
        name="i-lucide-folder-open"
        class="size-5 text-muted"
      />
      <p class="text-sm font-medium">
        No categories yet.
      </p>
      <p class="text-xs text-muted">
        Add the first one below. Courses need a category before they can be published.
      </p>
    </div>

    <ul
      v-else
      class="divide-y divide-default border border-default bg-default"
    >
      <li
        v-for="category in categories"
        :key="category.id"
      >
        <UForm
          v-if="editing?.id === category.id"
          :schema="editSchema"
          :state="editing"
          class="grid gap-3 bg-muted p-3 @lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_8rem] @lg:p-4"
          @submit="saveEdit"
          @keydown.esc="editing = null"
        >
          <UFormField
            label="Name"
            name="name"
          >
            <UInput
              v-model="editing.name"
              maxlength="60"
              autofocus
              class="w-full"
            />
          </UFormField>
          <UFormField
            label="Slug"
            name="slug"
          >
            <UInput
              v-model="editing.slug"
              maxlength="80"
              class="w-full"
            />
          </UFormField>
          <UFormField
            label="Order"
            name="sortOrder"
          >
            <UInputNumber
              v-model="editing.sortOrder"
              orientation="vertical"
              :min="0"
              :max="10000"
              maxlength="5"
              :format-options="{ useGrouping: false }"
              class="w-full"
            />
          </UFormField>
          <div class="grid grid-cols-2 gap-2 @lg:col-span-3 @lg:flex @lg:justify-end">
            <UButton
              color="neutral"
              variant="outline"
              class="justify-center"
              :disabled="pending === 'save'"
              @click="editing = null"
            >
              Cancel
            </UButton>
            <UButton
              type="submit"
              class="justify-center"
              :loading="pending === 'save'"
              :disabled="pending !== null && pending !== 'save'"
            >
              Save
            </UButton>
          </div>
        </UForm>

        <div
          v-else
          class="flex items-start gap-2 p-3"
        >
          <div class="min-w-0 flex-1">
            <p class="break-words font-medium">
              {{ category.name }}
            </p>
            <p class="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-muted">
              <span
                class="truncate"
                :title="`/${category.slug}`"
              >/{{ category.slug }}</span>
              <span aria-hidden="true">·</span>
              <span class="shrink-0 tabular-nums">Order {{ category.sortOrder }}</span>
            </p>
          </div>
          <div class="-my-0.5 flex shrink-0 gap-1">
            <UButton
              size="sm"
              variant="ghost"
              color="neutral"
              icon="i-lucide-pencil"
              :aria-label="`Edit ${category.name}`"
              :disabled="pending !== null"
              @click="startEdit(category)"
            />
            <UButton
              size="sm"
              variant="ghost"
              color="error"
              icon="i-lucide-trash-2"
              :aria-label="`Delete ${category.name}`"
              :loading="pending === `delete:${category.id}`"
              :disabled="pending !== null && pending !== `delete:${category.id}`"
              @click="remove(category)"
            />
          </div>
        </div>
      </li>
    </ul>

    <UForm
      v-if="!loadFailed"
      ref="createForm"
      :schema="createSchema"
      :state="state"
      :validate-on="addTried ? ['input'] : []"
      class="grid items-start gap-3 border-t border-default pt-4 @md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"
      @submit="create"
      @error="addTried = true"
    >
      <UFormField
        label="New category"
        name="name"
        eager-validation
      >
        <UInput
          v-model="state.name"
          class="w-full"
          placeholder="Data science"
          maxlength="60"
        />
      </UFormField>
      <UFormField
        label="Slug"
        name="slug"
        eager-validation
      >
        <UInput
          v-model="state.slug"
          class="w-full"
          placeholder="data-science"
          maxlength="80"
          @input="slugEdited = true"
        />
      </UFormField>
      <UButton
        type="submit"
        icon="i-lucide-plus"
        class="justify-center @md:mt-6"
        :loading="pending === 'create'"
        :disabled="!loaded || (pending !== null && pending !== 'create')"
      >
        Add
      </UButton>
    </UForm>
  </div>
</template>
