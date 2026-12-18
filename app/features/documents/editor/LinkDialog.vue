<script setup lang="ts">
import * as v from "valibot";
import type { FormSubmitEvent } from "@nuxt/ui";
import { DOCUMENT_ELEMENTS } from "#shared/documents/blocks";

// The link box of the bubble toolbar (M17): a UModal, never the browser's prompt. The address is checked with the
// catalog's own link rule (the one the server applies), so a link the lesson would refuse is told at once.

const props = defineProps<{ href: string; hasLink: boolean }>();
const open = defineModel<boolean>("open", { required: true });
const emit = defineEmits<{ apply: [href: string]; remove: [] }>();

const rule = DOCUMENT_ELEMENTS.get("a")?.props?.href?.schema ?? v.string();
const schema = v.object({
  href: v.pipe(
    v.string(),
    v.trim(),
    v.rawCheck(({ dataset, addIssue }) => {
      const result = v.safeParse(rule, dataset.value);
      if (dataset.typed && !result.success) addIssue({ message: result.issues[0]?.message ?? "Not a link a lesson can hold" });
    }),
  ),
});
const state = reactive({ href: "" });

watch(open, (isOpen) => {
  if (isOpen) state.href = props.href;
});

function submit(event: FormSubmitEvent<v.InferOutput<typeof schema>>) {
  emit("apply", event.data.href);
  open.value = false;
}
</script>

<template>
  <UModal
    v-model:open="open"
    title="Link"
    description="Where the selected text goes. Use an https, http or mailto link, a /courses/ path or a #anchor."
  >
    <template #body>
      <UForm
        :schema="schema"
        :state="state"
        class="space-y-4"
        @submit="submit"
      >
        <UFormField
          label="Address"
          name="href"
        >
          <UInput
            v-model="state.href"
            class="w-full"
            placeholder="https://example.com"
            autofocus
            data-testid="link-href"
          />
        </UFormField>
        <div class="flex flex-wrap justify-end gap-2">
          <UButton
            v-if="hasLink"
            type="button"
            color="error"
            variant="outline"
            label="Remove link"
            data-testid="link-remove"
            @click="emit('remove'); open = false"
          />
          <UButton
            type="button"
            color="neutral"
            variant="outline"
            label="Cancel"
            @click="open = false"
          />
          <UButton
            type="submit"
            label="Apply"
            data-testid="link-apply"
          />
        </div>
      </UForm>
    </template>
  </UModal>
</template>
