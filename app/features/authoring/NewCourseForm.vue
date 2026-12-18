<script setup lang="ts">
import type { FormSubmitEvent } from "@nuxt/ui";
import * as v from "valibot";
import { courseTitleSchema, slugFromTitle } from "#shared/courses";
import { useRpc } from "~/utils/rpc";
import { useAuthorDraft } from "~/utils/author-leave";
import { useAuthorErrors } from "./useAuthorErrors";

// The title of a new draft course (the slug box only shows the hidden slug; part B of M20 removes it); on success it opens the new course's page. Used in the author home's side
// column on a wide screen and in its "New course" dialog on a narrow one.

const { autofocus = false } = defineProps<{ autofocus?: boolean }>();

const { report } = useAuthorErrors();
const schema = v.object({ title: courseTitleSchema });
const state = reactive({ title: "", slug: "" });
const savedDraft = ref(JSON.stringify(state));
const dirty = computed(() => JSON.stringify(state) !== savedDraft.value);
useAuthorDraft(() => dirty.value);
const creating = ref(false);
defineExpose({ dirty, creating });

watch(
  () => state.title,
  (value) => {
    state.slug = slugFromTitle(value);
  },
);

async function create(event: FormSubmitEvent<v.InferOutput<typeof schema>>) {
  const submittedDraft = JSON.stringify(state);
  creating.value = true;
  try {
    const course = await useRpc().course.create({ title: event.data.title });
    savedDraft.value = submittedDraft;
    await navigateTo(`/author/courses/${course.id}`);
  } catch (error) {
    await report(error);
  } finally {
    creating.value = false;
  }
}
</script>

<template>
  <UForm
    :schema="schema"
    :state="state"
    class="space-y-4"
    @submit="create"
  >
    <UFormField
      label="New course title"
      name="title"
    >
      <UInput
        v-model="state.title"
        maxlength="120"
        placeholder="Web development basics"
        :autofocus="autofocus"
        class="w-full"
      />
    </UFormField>
    <UFormField
      label="Slug"
      name="slug"
      help="Made from the title. The course address uses its id."
    >
      <UInput
        v-model="state.slug"
        disabled
        placeholder="web-development-basics"
        class="w-full"
      />
    </UFormField>
    <UButton
      type="submit"
      icon="i-lucide-plus"
      block
      :loading="creating"
    >
      Create draft
    </UButton>
  </UForm>
</template>
