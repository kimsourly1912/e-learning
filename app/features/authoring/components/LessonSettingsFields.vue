<script setup lang="ts">
import type { LessonView } from "#shared/contracts/lesson";
import { LESSON_DESCRIPTION_MAX } from "#shared/documents";
import type { LessonDetailsState } from "~/features/authoring/schemas/lesson-details";
import type { AddressInfo } from "~/features/authoring/utils/address";
import AuthorAddress from "./AuthorAddress.vue";
import DurationInput from "./DurationInput.vue";

// The lesson's fields, shown where they fit: the settings column (wide screen), the settings dialog (narrow) or, for a
// video or a quiz, the main column. They belong to the page's one UForm, which checks them and turns them off in a save.

const props = defineProps<{
  lesson: LessonView;
  /** Null until the course's status is known: no Address shows. */
  address: AddressInfo | null;
}>();
/** The editor's own reactive form, not a copy: "Unsaved changes" must see every letter. */
const form = defineModel<LessonDetailsState>("form", { required: true });
</script>

<template>
  <div class="space-y-4">
    <UFormField
      label="Title"
      name="title"
    >
      <UInput
        v-model="form.title"
        maxlength="120"
        class="w-full"
        data-testid="lesson-title"
      />
    </UFormField>
    <template v-if="props.lesson.type === 'document'">
      <UFormField
        label="Description (optional)"
        name="description"
        :help="`${form.description.length} / ${LESSON_DESCRIPTION_MAX} · Shown in search results`"
      >
        <AutoTextarea
          v-model="form.description"
          :rows="2"
          :maxlength="LESSON_DESCRIPTION_MAX"
          class="w-full"
          data-testid="lesson-description"
        />
      </UFormField>
    </template>
    <UFormField
      v-if="props.lesson.type === 'video'"
      label="YouTube or Vimeo link"
      name="videoLink"
      help="Swapping the video keeps every learner's progress."
    >
      <UInput
        v-model="form.videoLink"
        icon="i-lucide-link"
        class="w-full"
      />
    </UFormField>
    <DurationInput
      v-model="form.durationSeconds"
      :legend="props.lesson.type === 'video' ? 'Video length' : 'Estimated time'"
      :compact="props.lesson.type === 'document'"
    />
    <p
      v-if="props.lesson.type === 'quiz'"
      class="text-sm text-muted"
    >
      Questions save on their own, below.
    </p>
    <AuthorAddress
      v-if="props.address"
      :address="props.address"
      label="Lesson address"
      inline
    />
  </div>
</template>
