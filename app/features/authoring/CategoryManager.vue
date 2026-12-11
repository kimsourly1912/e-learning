<script setup lang="ts">
import * as v from "valibot";
import type { CategoryView } from "#shared/contracts/category";
import { categoryNameSchema, slugFromTitle, slugSchema } from "#shared/courses";
import { useRpc } from "~/utils/rpc";
import { useAuthorErrors } from "./useAuthorErrors";

// Categories: add, rename, reorder by number, delete. Each save sends the version it loaded.

const emit = defineEmits<{ changed: [categories: CategoryView[]] }>();
const { report } = useAuthorErrors();
const toast = useToast();

const categories = ref<CategoryView[]>([]);
const name = ref("");
const slug = ref("");
const slugEdited = ref(false);
const busy = ref(false);
const editing = ref<{ id: string; name: string; slug: string; sortOrder: number; version: number } | null>(null);

const nameError = computed(() => (name.value === "" ? null : firstIssue(categoryNameSchema, name.value)));
const slugError = computed(() => (slug.value === "" ? null : firstIssue(slugSchema, slug.value)));

function firstIssue(schema: v.GenericSchema, value: unknown) {
  const result = v.safeParse(schema, value);
  return result.success ? null : (result.issues[0]?.message ?? null);
}

watch(name, (value) => {
  if (!slugEdited.value) slug.value = slugFromTitle(value);
});

async function load() {
  try {
    categories.value = await useRpc().category.list();
    emit("changed", categories.value);
  } catch (error) {
    await report(error);
  }
}

async function create() {
  if (!name.value || nameError.value || slugError.value) return;
  busy.value = true;
  try {
    await useRpc().category.create({ name: name.value.trim(), slug: slug.value.trim(), sortOrder: categories.value.length });
    name.value = "";
    slug.value = "";
    slugEdited.value = false;
    await load();
  } catch (error) {
    await report(error);
  } finally {
    busy.value = false;
  }
}

async function saveEdit() {
  if (!editing.value) return;
  busy.value = true;
  try {
    const { id, version, ...fields } = editing.value;
    await useRpc().category.update({ id, expectedVersion: version, ...fields, name: fields.name.trim(), slug: fields.slug.trim() });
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
    <ul class="divide-y divide-default rounded-md border border-default">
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
        <template v-if="editing?.id === category.id">
          <UInput
            v-model="editing.name"
            aria-label="Name"
            class="w-48"
          />
          <UInput
            v-model="editing.slug"
            aria-label="Slug"
            class="w-48"
          />
          <UInputNumber
            v-model="editing.sortOrder"
            aria-label="Order"
            :min="0"
            class="w-28"
          />
          <UButton
            size="sm"
            :loading="busy"
            @click="saveEdit"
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
        </template>
        <template v-else>
          <span class="font-medium">{{ category.name }}</span>
          <span class="text-sm text-muted">/{{ category.slug }}</span>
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

    <form
      class="flex flex-wrap items-start gap-2"
      @submit.prevent="create"
    >
      <UFormField
        label="New category"
        :error="nameError ?? undefined"
      >
        <UInput
          v-model="name"
          placeholder="Data science"
          maxlength="60"
        />
      </UFormField>
      <UFormField
        label="Slug"
        :error="slugError ?? undefined"
      >
        <UInput
          v-model="slug"
          placeholder="data-science"
          maxlength="80"
          @input="slugEdited = true"
        />
      </UFormField>
      <UButton
        type="submit"
        class="mt-6"
        :loading="busy"
        :disabled="!name || Boolean(nameError || slugError)"
      >
        Add
      </UButton>
    </form>
  </div>
</template>
