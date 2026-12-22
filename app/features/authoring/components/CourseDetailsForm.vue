<script setup lang="ts">
import type { FormErrorEvent, FormSubmitEvent } from "@nuxt/ui";
import type { CategoryView } from "#shared/contracts/category";
import type { CourseView } from "#shared/contracts/course";
import { COURSE_DESCRIPTION_MAX, COURSE_SUMMARY_MAX } from "#shared/courses";
import { NO_CATEGORY, courseDetailsSchema } from "~/features/authoring/schemas/course-details";
import type { CourseDetails, CourseDetailsState } from "~/features/authoring/schemas/course-details";
import { courseAddress } from "~/features/authoring/utils/address";
import AuthorAddress from "./AuthorAddress.vue";

// The Details tab. Its buttons come in the `actions` slot and sit outside it on a wide screen; "Questions per try" is on
// the Final exam tab but belongs to this form too.

const props = defineProps<{
  course: CourseView;
  categories: readonly CategoryView[];
  readOnly: boolean;
  /**
   * `@save`, as a prop so the form can await it: UForm keeps its fields off until the answer is in. An emitted event
   * can't be awaited, and letters typed meanwhile would be overwritten by the answer.
   */
  onSave: (details: CourseDetails) => Promise<void>;
}>();
/** The editor's own reactive form, not a copy: "Unsaved changes" must see every letter. */
const form = defineModel<CourseDetailsState>("form", { required: true });
const emit = defineEmits<{
  /** The schema stopped a save. The field may be on another tab. */
  invalid: [event: FormErrorEvent];
}>();

const uform = useTemplateRef("uform");
const categoryField = useTemplateRef("categoryField");

const categoryItems = computed(() => [
  { label: "No category yet", value: NO_CATEGORY },
  ...props.categories.map((category) => ({ label: category.name, value: category.id })),
]);

function submit(event: FormSubmitEvent<CourseDetails>) {
  return props.onSave(event.data);
}

function focusCategory() {
  categoryField.value?.querySelector("button")?.focus();
}

function clearErrors() {
  uform.value?.clear();
}

defineExpose({ focusCategory, clearErrors });
</script>

<template>
  <UForm
    id="course-details"
    ref="uform"
    :schema="courseDetailsSchema"
    :state="form"
    :disabled="props.readOnly"
    class="border border-default bg-default"
    @submit="submit"
    @error="emit('invalid', $event)"
  >
    <div class="z-10 flex min-h-13 max-lg:sticky max-lg:top-[57px] items-center justify-between gap-3 border-b border-default bg-default px-5 py-3">
      <h2 class="text-base font-semibold">
        Details
      </h2>
      <slot name="actions" />
    </div>
    <p class="px-5 pt-4 text-sm text-muted">
      What learners see in the catalog and on the course page.
    </p>
    <div class="grid gap-4 p-5 md:grid-cols-2">
      <UFormField
        label="Title"
        name="title"
      >
        <UInput
          v-model="form.title"
          maxlength="120"
          class="w-full"
        />
      </UFormField>
      <AuthorAddress
        :address="courseAddress({ courseId: props.course.id, published: props.course.status === 'published' })"
        label="Course address"
      />
      <div
        ref="categoryField"
        class="md:col-span-2"
      >
        <UFormField
          label="Category"
          name="categoryId"
          :help="props.categories.length === 0
            ? 'There are no categories yet. The admin adds them; a course needs one to be published.'
            : 'Learners filter the catalog by it. Needed to publish.'"
        >
          <USelect
            v-model="form.categoryId"
            :items="categoryItems"
            class="w-full md:w-1/2"
          />
        </UFormField>
      </div>
      <UFormField
        label="Summary"
        name="summary"
        class="md:col-span-2"
        :help="`Shown on the catalog card. ${form.summary.length}/${COURSE_SUMMARY_MAX}`"
      >
        <AutoTextarea
          v-model="form.summary"
          :maxlength="COURSE_SUMMARY_MAX"
          :rows="2"
          class="w-full"
        />
      </UFormField>
      <UFormField
        label="Description"
        name="description"
        class="md:col-span-2"
        :help="`Shown on the course page. ${form.description.length}/${COURSE_DESCRIPTION_MAX}`"
      >
        <AutoTextarea
          v-model="form.description"
          :maxlength="COURSE_DESCRIPTION_MAX"
          :rows="6"
          class="w-full"
        />
      </UFormField>
    </div>
  </UForm>
</template>
