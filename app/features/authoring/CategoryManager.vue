<script setup lang="ts">
import type { FormSubmitEvent } from "@nuxt/ui";
import * as v from "valibot";
import type { CategoryView } from "#shared/contracts/category";
import { categoryNameSchema, slugFromTitle, slugSchema, sortOrderSchema } from "#shared/courses";
import { useRpc } from "~/utils/rpc";
import { useAuthorErrors } from "./useAuthorErrors";

// Categories: add, rename, reorder by number, delete. Each save sends the version it loaded.

const emit = defineEmits<{ changed: [categories: CategoryView[]] }>();
const { report } = useAuthorErrors();
const toast = useToast();

const createSchema = v.object({ name: categoryNameSchema, slug: slugSchema });
const editSchema = v.object({ name: categoryNameSchema, slug: slugSchema, sortOrder: sortOrderSchema });

const categories = ref<CategoryView[]>([]);
const state = reactive({ name: "", slug: "" });
const createForm = useTemplateRef("createForm");
const slugEdited = ref(false);
const busy = ref(false);
const editing = ref<{ id: string; name: string; slug: string; sortOrder: number; version: number } | null>(null);

watch(
  () => state.name,
  (value) => {
    if (!slugEdited.value) state.slug = slugFromTitle(value);
  },
);

async function load() {
  try {
    categories.value = await useRpc().category.list();
    emit("changed", categories.value);
  } catch (error) {
    await report(error);
  }
}

async function create(event: FormSubmitEvent<v.InferOutput<typeof createSchema>>) {
  busy.value = true;
  try {
    await useRpc().category.create({ ...event.data, sortOrder: categories.value.length });
    state.name = "";
    state.slug = "";
    slugEdited.value = false;
    createForm.value?.clear();
    await load();
  } catch (error) {
    await report(error);
  } finally {
    busy.value = false;
  }
}

async function saveEdit(event: FormSubmitEvent<v.InferOutput<typeof editSchema>>) {
  if (!editing.value) return;
  busy.value = true;
  try {
    const { id, version } = editing.value;
    await useRpc().category.update({ id, expectedVersion: version, ...event.data });
    editing.value = null;
    toast.add({ title: "Category saved" });
  } catch (error) {
    await report(error);
  } finally {
    busy.value = false;
    await load();
  }
}

async function remove(category: CategoryView) {
  if (!window.confirm(`Delete the category "${category.name}"?`)) return;
  busy.value = true;
  try {
    await useRpc().category.delete({ id: category.id, expectedVersion: category.version });
  } catch (error) {
    await report(error);
  } finally {
    busy.value = false;
    await load();
  }
}

onMounted(load);
</script>

<template>
  <div class="space-y-4">
    <ul class="divide-y divide-default border border-default">
      <li
        v-if="categories.length === 0"
        class="p-3 text-sm text-muted"
      >
        No categories yet.
      </li>
      <li
        v-for="category in categories"
        :key="category.id"
        class="flex flex-wrap items-center gap-2 p-3"
      >
        <UForm
          v-if="editing?.id === category.id"
          :schema="editSchema"
          :state="editing"
          class="flex w-full flex-wrap items-start gap-2"
          @submit="saveEdit"
        >
          <UFormField
            name="name"
            class="w-full sm:w-auto"
          >
            <UInput
              v-model="editing.name"
              aria-label="Name"
              maxlength="60"
              class="w-full sm:w-48"
            />
          </UFormField>
          <UFormField
            name="slug"
            class="w-full sm:w-auto"
          >
            <UInput
              v-model="editing.slug"
              aria-label="Slug"
              maxlength="80"
              class="w-full sm:w-48"
            />
          </UFormField>
          <UFormField name="sortOrder">
            <UInputNumber
              v-model="editing.sortOrder"
              aria-label="Order"
              :min="0"
              class="w-28"
            />
          </UFormField>
          <UButton
            type="submit"
            size="sm"
            :loading="busy"
          >
            Save
          </UButton>
          <UButton
            size="sm"
            variant="ghost"
            color="neutral"
            @click="editing = null"
          >
            Cancel
          </UButton>
        </UForm>
        <template v-else>
          <span class="min-w-0 break-words font-medium">{{ category.name }}</span>
          <span class="min-w-0 break-all text-sm text-muted">/{{ category.slug }}</span>
          <span class="ms-auto flex gap-1">
            <UButton
              size="sm"
              variant="ghost"
              color="neutral"
              icon="i-lucide-pencil"
              aria-label="Edit"
              @click="editing = { ...category }"
            />
            <UButton
              size="sm"
              variant="ghost"
              color="error"
              icon="i-lucide-trash-2"
              aria-label="Delete"
              :disabled="busy"
              @click="remove(category)"
            />
          </span>
        </template>
      </li>
    </ul>

    <UForm
      ref="createForm"
      :schema="createSchema"
      :state="state"
      :validate-on="['input']"
      class="flex flex-wrap items-start gap-2"
      @submit="create"
    >
      <UFormField
        label="New category"
        name="name"
        class="w-full sm:w-auto"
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
        class="w-full sm:w-auto"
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
        class="sm:mt-6"
        :loading="busy"
      >
        Add
      </UButton>
    </UForm>
  </div>
</template>
