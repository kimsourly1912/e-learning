<script setup lang="ts">
import type { FormSubmitEvent } from "@nuxt/ui";
import * as v from "valibot";
import type { AdminCategoryItem } from "#shared/contracts/category";
import { categoryNameSchema, slugFromTitle, slugSchema } from "#shared/courses";
import { rpcErrorCode, useRpc } from "~/utils/rpc";
import { useAuthorErrors } from "~/features/authoring";

// Adds a category, or changes one. A new one's address follows its name until the admin edits it; an existing one's
// address stays, because links use it. If someone changed the category meanwhile, what was typed stays and the latest is
// named: only a second Save replaces it.

const props = defineProps<{
  /** The category to change, as last read; null adds one. */
  category: AdminCategoryItem | null;
  /** The place of a new category: after every other one. */
  nextOrder: number;
}>();
const emit = defineEmits<{ close: []; saved: []; stale: [] }>();

const { messageFor, report } = useAuthorErrors();
const toast = useToast();

const schema = v.object({ name: categoryNameSchema, slug: slugSchema });
const state = reactive({ name: props.category?.name ?? "", slug: props.category?.slug ?? "" });
const editSlug = ref(false);
const busy = ref(false);
const problem = ref<string | null>(null);
const stale = ref(false);

watch(() => state.name, (name) => {
  if (!props.category && !editSlug.value) state.slug = slugFromTitle(name);
});

async function save(event: FormSubmitEvent<v.InferOutput<typeof schema>>) {
  if (busy.value) return;
  busy.value = true;
  problem.value = null;
  stale.value = false;
  const current = props.category;
  try {
    if (current) await useRpc().category.update({ id: current.id, expectedVersion: current.version, sortOrder: current.sortOrder, ...event.data });
    else await useRpc().category.create({ ...event.data, sortOrder: props.nextOrder });
    toast.add({ title: current ? "Category saved" : "Category added" });
    emit("saved");
  } catch (error) {
    const code = rpcErrorCode(error);
    if (code === "UNAUTHENTICATED") await report(error);
    else if (code === "VERSION_CONFLICT") {
      stale.value = true;
      emit("stale");
    } else {
      problem.value = messageFor(error);
      if (code === "SLUG_TAKEN") editSlug.value = true;
    }
  } finally {
    busy.value = false;
  }
}

/** A name with no Latin letters gives no address: show the field, so its message has a place. */
function onInvalid() {
  if (!v.is(slugSchema, state.slug)) editSlug.value = true;
}
</script>

<template>
  <UModal
    :open="true"
    :title="category ? 'Edit category' : 'Add a category'"
    :description="category ? undefined : 'It goes to the end of the list. Sort moves it.'"
    :dismissible="!busy"
    :close="!busy"
    @update:open="(open: boolean) => { if (!open) emit('close') }"
  >
    <template #body>
      <UForm
        :schema="schema"
        :state="state"
        class="space-y-4"
        data-testid="category-form"
        @submit="save"
        @error="onInvalid"
      >
        <UFormField
          label="Name"
          name="name"
        >
          <UInput
            v-model="state.name"
            maxlength="60"
            placeholder="Data science"
            autofocus
            class="w-full"
          />
        </UFormField>
        <UFormField
          v-if="editSlug"
          label="Address"
          name="slug"
          :help="category ? 'Links to the old address stop working.' : 'Lowercase letters, numbers and hyphens.'"
        >
          <UInput
            v-model="state.slug"
            maxlength="80"
            placeholder="data-science"
            class="w-full"
          />
        </UFormField>
        <div
          v-else
          class="flex items-center justify-between gap-3 text-sm text-muted"
        >
          <p
            class="min-w-0 break-all"
            data-testid="category-address"
          >
            Address: /courses?category={{ state.slug || "…" }}
          </p>
          <UButton
            size="sm"
            color="neutral"
            variant="link"
            label="Edit"
            aria-label="Edit the address"
            @click="editSlug = true"
          />
        </div>
        <UAlert
          v-if="stale && category"
          color="warning"
          variant="subtle"
          title="This category changed since you opened it"
          :description="`It is now “${category.name}” (${category.slug}). Save again to replace it with yours.`"
          role="alert"
          data-testid="category-stale"
        />
        <UAlert
          v-if="problem"
          color="error"
          variant="subtle"
          :title="problem"
          role="alert"
          data-testid="category-problem"
        />
        <div class="flex justify-end gap-2">
          <UButton
            color="neutral"
            variant="outline"
            label="Cancel"
            :disabled="busy"
            @click="emit('close')"
          />
          <UButton
            type="submit"
            :label="category ? 'Save' : 'Add category'"
            :loading="busy"
          />
        </div>
      </UForm>
    </template>
  </UModal>
</template>
