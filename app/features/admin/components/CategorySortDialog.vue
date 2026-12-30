<script setup lang="ts">
import { VueDraggable } from "vue-draggable-plus";
import type { AdminCategoryItem } from "#shared/contracts/category";
import { useAuthorErrors } from "~/features/authoring";
import { useConfirmDiscard } from "~/utils/author-leave";
import { rpcErrorCode, useRpc } from "~/utils/rpc";

// The order of the categories, as short rows: drag one by its handle, or focus the handle and use the arrow keys. Nothing
// is saved until Save order, which sends the whole list with every version. If the list changed meanwhile, the dialog
// shows the latest one and the admin moves again. The outline's ReorderBoard works the same way.

const props = defineProps<{
  /** In the saved order, as last read. */
  categories: AdminCategoryItem[];
}>();
const emit = defineEmits<{
  close: [];
  saved: [categories: AdminCategoryItem[]];
  /** The list changed meanwhile: the page reads it again. */
  stale: [];
}>();

const { report } = useAuthorErrors();
const askDiscard = useConfirmDiscard();

const rows = ref([...props.categories]);
const saving = ref(false);
const conflict = ref(false);
const announcement = ref("");
const list = useTemplateRef("list");
const changed = computed(() => rows.value.some((row, index) => row.id !== props.categories[index]?.id));

// Only a list read again after a conflict changes while the dialog is open.
watch(() => props.categories, (latest) => {
  rows.value = [...latest];
});

async function requestClose() {
  if (!saving.value && (!changed.value || await askDiscard())) emit("close");
}

interface OnKeyOptions {
  event: KeyboardEvent;
  index: number;
}

async function onKey(options: OnKeyOptions) {
  const { event, index } = options;
  const offset = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
  if (!offset) return;
  event.preventDefault();
  const to = index + offset;
  if (saving.value || to < 0 || to >= rows.value.length) return;
  const next = [...rows.value];
  const [moved] = next.splice(index, 1);
  if (!moved) return;
  next.splice(to, 0, moved);
  rows.value = next;
  announcement.value = `“${moved.name}” moved to position ${to + 1} of ${next.length}.`;
  await nextTick();
  list.value?.querySelector<HTMLElement>(`[data-handle="${moved.id}"]`)?.focus();
}

async function save() {
  if (saving.value) return;
  saving.value = true;
  conflict.value = false;
  try {
    emit("saved", await useRpc().category.reorder({ categories: rows.value.map(({ id, version }) => ({ id, expectedVersion: version })) }));
  } catch (error) {
    if (rpcErrorCode(error) === "VERSION_CONFLICT") {
      conflict.value = true;
      emit("stale");
    } else {
      await report(error);
    }
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <UModal
    :open="true"
    title="Sort categories"
    description="Drag to set the order learners see."
    :dismissible="!saving"
    :close="!saving"
    @update:open="(open: boolean) => { if (!open) requestClose() }"
  >
    <template #body>
      <div
        ref="list"
        data-testid="category-sort"
      >
        <UAlert
          v-if="conflict"
          class="mb-4"
          color="warning"
          variant="subtle"
          title="The categories changed meanwhile"
          description="This is the latest list. Make your moves again, then save."
          role="alert"
          data-testid="category-sort-conflict"
        />
        <VueDraggable
          v-model="rows"
          tag="ol"
          class="divide-y divide-default border border-default bg-default"
          aria-label="Categories"
          handle="[data-drag-handle]"
          :disabled="saving"
          :animation="150"
          ghost-class="opacity-40"
        >
          <li
            v-for="(category, index) in rows"
            :key="category.id"
            class="flex items-center gap-2 bg-default py-1 pr-3 pl-1"
            data-testid="category-sort-row"
          >
            <UButton
              data-drag-handle
              :data-handle="category.id"
              icon="i-lucide-grip-vertical"
              color="neutral"
              variant="ghost"
              size="sm"
              class="shrink-0 cursor-grab touch-none active:cursor-grabbing"
              :aria-label="`Move ${category.name}`"
              aria-describedby="category-sort-help"
              @keydown="onKey({ event: $event, index })"
            />
            <span class="min-w-4 shrink-0 text-xs text-muted tabular-nums">{{ index + 1 }}</span>
            <span class="min-w-0 flex-1 truncate font-medium">{{ category.name }}</span>
          </li>
        </VueDraggable>
        <p
          id="category-sort-help"
          class="sr-only"
        >
          Press the up or down arrow key to move it one place.
        </p>
        <p
          class="sr-only"
          aria-live="polite"
        >
          {{ announcement }}
        </p>
      </div>
    </template>
    <template #footer>
      <!-- Two equal buttons across a phone; at the end of the row on a wider screen. -->
      <div class="grid w-full grid-cols-2 gap-2 sm:flex sm:justify-end">
        <UButton
          color="neutral"
          variant="outline"
          block
          class="sm:w-auto"
          label="Cancel"
          :disabled="saving"
          @click="requestClose()"
        />
        <UButton
          block
          class="sm:w-auto"
          label="Save order"
          :loading="saving"
          :disabled="!changed"
          data-testid="category-sort-save"
          @click="save"
        />
      </div>
    </template>
  </UModal>
</template>
