<script setup lang="ts">
import { blockFields, checkField, fieldText, fieldValue } from "~/features/documents/editor/block-fields";
import type { PropChange } from "~/features/documents/editor/block-fields";

// The generic props form (M17): one field per labelled prop of the block in the catalog, checked with the catalog's own
// rule. It only reports the change; the node view writes it to the node. A required prop that is empty says so. The
// server still decides what is kept: this is for faster, clearer messages.

const props = defineProps<{ node: string; attrs: Record<string, unknown>; only?: readonly string[] }>();
const emit = defineEmits<{ update: [change: PropChange] }>();

/** A choice with no value set (an optional picklist) is this item: USelect can't hold an empty value. */
const NOT_SET = "__not-set";

const fields = computed(() => blockFields(props.node).filter((field) => !props.only || props.only.includes(field.key)));

function items(field: (typeof fields.value)[number]) {
  return [...(field.required ? [] : [{ label: "Not set", value: NOT_SET }]), ...field.options.map((option) => ({ label: option, value: option }))];
}

function error(field: (typeof fields.value)[number]) {
  return checkField({ node: props.node, key: field.key, value: props.attrs[field.key] }) ?? undefined;
}

function setText(options: { field: (typeof fields.value)[number]; text: string }) {
  const { field, text } = options;
  emit("update", { key: field.key, value: fieldValue({ field, text }) });
}

function setChoice(options: { field: (typeof fields.value)[number]; value: unknown }) {
  const { field, value } = options;
  emit("update", { key: field.key, value: value === NOT_SET || value == null ? null : String(value) });
}
</script>

<template>
  <!-- Two columns only where the form itself is wide: in the block bar's popover it is one. -->
  <div class="@container">
    <div class="grid gap-3 @md:grid-cols-2">
    <UFormField
      v-for="field in fields"
      :key="field.key"
      :label="field.label"
      :name="field.key"
      :error="error(field)"
      size="sm"
    >
      <USelect
        v-if="field.kind === 'choice'"
        :model-value="attrs[field.key] == null ? NOT_SET : String(attrs[field.key])"
        :items="items(field)"
        class="w-full"
        :data-testid="`prop-${field.key}`"
        @update:model-value="setChoice({ field, value: $event })"
      />
      <UInput
        v-else
        :model-value="fieldText(attrs[field.key])"
        :placeholder="field.kind === 'lines' ? '1, 3, 5' : undefined"
        class="w-full"
        :data-testid="`prop-${field.key}`"
        @keydown.enter.prevent
        @update:model-value="setText({ field, text: String($event) })"
      />
    </UFormField>
    </div>
  </div>
</template>
