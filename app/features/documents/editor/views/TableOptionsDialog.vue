<script setup lang="ts">
import * as v from "valibot";
import type { FormSubmitEvent } from "@nuxt/ui";
import { TABLE_SWATCH_CLASSES } from "#shared/documents/table-classes";
import { TABLE_COLORS, TABLE_OPTIONS_MAX, TABLE_OPTION_LABEL_MAX, cleanOptionLabel } from "#shared/documents/table-look";
import type { TableOption } from "#shared/documents/table-look";
import { colorName } from "~/features/documents/editor/table-menus";

// The options of a dropdown column (decision 0081): their words, colours and order. A renamed option is renamed in the
// column's cells too; a removed one leaves its words in the cells that had it, as plain text.

const props = defineProps<{ options: readonly TableOption[] }>();
const open = defineModel<boolean>("open", { required: true });
const emit = defineEmits<{ save: [change: { options: TableOption[]; renamed: Map<string, string> }] }>();

const schema = v.object({
  options: v.pipe(
    v.array(v.object({
      label: v.pipe(v.string(), v.transform(cleanOptionLabel), v.minLength(1, "Write something here"), v.maxLength(TABLE_OPTION_LABEL_MAX, `At most ${TABLE_OPTION_LABEL_MAX} characters`)),
      color: v.picklist(TABLE_COLORS),
      was: v.nullable(v.string()),
    })),
    v.minLength(1, "Add an option"),
    v.maxLength(TABLE_OPTIONS_MAX, `At most ${TABLE_OPTIONS_MAX} options`),
    v.rawCheck(({ dataset, addIssue }) => {
      if (!dataset.typed) return;
      const labels = dataset.value.map((option) => option.label);
      labels.forEach((label, index) => {
        if (label === "" || labels.indexOf(label) === index) return;
        const input = dataset.value;
        addIssue({
          message: "Another option has this name",
          path: [
            { type: "array", origin: "value", input, key: index, value: input[index] },
            { type: "object", origin: "value", input: input[index]!, key: "label", value: label },
          ],
        });
      });
    }),
  ),
});

interface OptionRow {
  id: string;
  label: string;
  color: TableOption["color"];
  /** The label it had when the box opened; null for a new one. */
  was: string | null;
}
const state = reactive<{ options: OptionRow[] }>({ options: [] });
const colors = TABLE_COLORS.map((color) => ({ label: colorName(color), value: color, icon: "i-lucide-square", ui: { itemLeadingIcon: TABLE_SWATCH_CLASSES[color] } }));

watch(open, (isOpen) => {
  if (isOpen) state.options = props.options.map((option) => ({ ...option, id: crypto.randomUUID(), was: option.label }));
}, { immediate: true });

function add() {
  state.options.push({ id: crypto.randomUUID(), label: "", color: TABLE_COLORS[state.options.length % TABLE_COLORS.length]!, was: null });
}

function submit(event: FormSubmitEvent<v.InferOutput<typeof schema>>) {
  const { options } = event.data;
  const renamed = new Map(options.flatMap(({ label, was }) => (was !== null && was !== label ? [[was, label] as const] : [])));
  emit("save", { options: options.map(({ label, color }) => ({ label, color })), renamed });
  open.value = false;
}
</script>

<template>
  <UModal
    v-model:open="open"
    title="Dropdown options"
    description="What this column's cells can say. Renaming an option renames it in the cells that have it."
  >
    <template #body>
      <UForm
        :schema="schema"
        :state="state"
        class="space-y-4"
        data-testid="table-options-form"
        @submit="submit"
      >
        <ul class="space-y-2">
          <li
            v-for="(option, index) in state.options"
            :key="option.id"
            class="flex items-start gap-2"
          >
            <UFormField
              :name="`options.${index}.label`"
              :label="`Option ${index + 1}`"
              class="min-w-0 flex-1"
              :ui="{ label: 'sr-only' }"
            >
              <UInput
                v-model="option.label"
                class="w-full"
                data-testid="option-label"
              />
            </UFormField>
            <USelect
              v-model="option.color"
              :items="colors"
              class="w-32"
              :aria-label="`Color of option ${index + 1}`"
            />
            <UButton
              color="neutral"
              variant="ghost"
              icon="i-lucide-trash-2"
              :aria-label="`Remove option ${index + 1}`"
              @click="state.options.splice(index, 1)"
            />
          </li>
        </ul>
        <UFormField name="options">
          <UButton
            color="neutral"
            variant="outline"
            icon="i-lucide-plus"
            label="Add an option"
            :disabled="state.options.length >= TABLE_OPTIONS_MAX"
            data-testid="option-add"
            @click="add"
          />
        </UFormField>
        <div class="flex flex-wrap justify-end gap-2">
          <UButton
            color="neutral"
            variant="outline"
            label="Cancel"
            @click="open = false"
          />
          <UButton
            type="submit"
            label="Save options"
            data-testid="options-save"
          />
        </div>
      </UForm>
    </template>
  </UModal>
</template>
