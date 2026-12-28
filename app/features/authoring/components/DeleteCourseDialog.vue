<script setup lang="ts">
import * as v from "valibot";
import { courseTitleSchema } from "#shared/courses";

// Asks for the course's title before a permanent delete (decision 0086). Typing it only slows a mistake down: the server
// checks the owner, the state, the version and the learners.

const props = defineProps<{ title: string; deleting: boolean }>();
const emit = defineEmits<{ confirm: [] }>();
const open = defineModel<boolean>("open", { required: true });

/** The page shows a title with its runs of spaces as one, so that is what can be typed. */
function asShown(text: string) {
  return text.replace(/\s+/g, " ").trim();
}

const state = reactive({ title: "" });
const matches = computed(() => asShown(state.title) === asShown(props.title));
const schema = v.object({ title: courseTitleSchema });

watch(open, () => {
  state.title = "";
});

function submit() {
  if (matches.value && !props.deleting) emit("confirm");
}
</script>

<template>
  <UModal
    v-model:open="open"
    title="Delete this course permanently?"
    :description="`&quot;${props.title}&quot; will be deleted with its sections, lessons, questions and files. This can't be undone.`"
    :dismissible="!props.deleting"
    :close="!props.deleting"
  >
    <template #body>
      <UForm
        :schema="schema"
        :state="state"
        class="space-y-4"
        data-testid="delete-course-dialog"
        @submit="submit"
      >
        <UFormField
          label="Type the course title to confirm"
          name="title"
          :help="props.title"
        >
          <UInput
            v-model="state.title"
            class="w-full"
            autocomplete="off"
            autofocus
            :disabled="props.deleting"
            data-testid="delete-course-title"
          />
        </UFormField>
        <div class="flex justify-end gap-2">
          <UButton
            color="neutral"
            variant="outline"
            label="Cancel"
            :disabled="props.deleting"
            @click="open = false"
          />
          <UButton
            type="submit"
            color="error"
            label="Delete permanently"
            :loading="props.deleting"
            :disabled="!matches"
            data-testid="delete-course-confirm"
          />
        </div>
      </UForm>
    </template>
  </UModal>
</template>
