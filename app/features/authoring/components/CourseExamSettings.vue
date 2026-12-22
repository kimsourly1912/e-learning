<script setup lang="ts">
import type { CourseView } from "#shared/contracts/course";
import { EXAM_QUESTIONS_PER_TRY_MAX, EXAM_QUESTIONS_PER_TRY_MIN } from "#shared/questions";
import type { CourseDetailsState } from "~/features/authoring/schemas/course-details";
import { examPoolPercent } from "~/features/authoring/utils/course-editor";

// The Final exam tab: the switch, which saves itself, "Questions per try", which belongs to the details form and is saved
// with it, and how full the question pool is. It stays outside the UForm.

const props = defineProps<{
  course: CourseView;
  readOnly: boolean;
  /** The exam is being turned on or off. */
  switching: boolean;
  /** A change of the course is on its way, this switch included. */
  busy: boolean;
  /** The details are being saved. UForm can't reach "Questions per try" out here, so it is turned off by hand. */
  saving: boolean;
  /** Why the last try to turn the exam on was refused. */
  switchError: string | null;
}>();
/** The editor's own reactive form, not a copy, as in CourseDetailsForm. */
const form = defineModel<CourseDetailsState>("form", { required: true });
const emit = defineEmits<{ switch: [enabled: boolean] }>();

const poolPercent = computed(() => examPoolPercent(props.course));
</script>

<template>
  <section
    class="border border-default bg-default"
    aria-labelledby="exam-heading"
  >
    <div class="z-10 flex min-h-13 max-lg:sticky max-lg:top-[57px] items-center justify-between gap-3 border-b border-default bg-default px-5 py-3">
      <h2
        id="exam-heading"
        class="text-base font-semibold"
      >
        Final exam
      </h2>
      <slot name="actions" />
    </div>
    <p class="px-5 pt-4 text-sm text-muted">
      Each try draws its questions at random from the pool.
    </p>
    <div class="space-y-5 p-5">
      <div class="flex items-start justify-between gap-4">
        <div>
          <p class="text-sm font-medium">
            Final exam
          </p>
          <p
            id="exam-switch-help"
            class="mt-1 text-sm text-muted"
          >
            {{ props.course.examEnabled
              ? "Learners must pass the exam to get the certificate."
              : "No exam. Learners get the certificate when they finish every lesson and press Get certificate." }}
          </p>
        </div>
        <USwitch
          :model-value="props.course.examEnabled"
          :loading="props.switching"
          :disabled="props.busy || props.readOnly"
          aria-label="Final exam"
          aria-describedby="exam-switch-help"
          data-testid="exam-switch"
          @update:model-value="emit('switch', $event)"
        />
      </div>
      <UAlert
        v-if="props.switchError"
        color="warning"
        variant="subtle"
        icon="i-lucide-circle-alert"
        :title="props.switchError"
        role="alert"
        data-testid="exam-switch-error"
      />
      <template v-if="props.course.examEnabled">
        <UFormField
          label="Questions per try"
          name="examQuestionsPerTry"
          :help="`Between ${EXAM_QUESTIONS_PER_TRY_MIN} and ${EXAM_QUESTIONS_PER_TRY_MAX}. The pool needs twice as many.`"
        >
          <UInputNumber
            v-model="form.examQuestionsPerTry"
            orientation="vertical"
            :min="EXAM_QUESTIONS_PER_TRY_MIN"
            :max="EXAM_QUESTIONS_PER_TRY_MAX"
            :maxlength="String(EXAM_QUESTIONS_PER_TRY_MAX).length"
            :format-options="{ useGrouping: false }"
            :disabled="props.saving"
            class="w-32"
          />
        </UFormField>
        <USeparator />
      </template>
      <div>
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p class="text-2xs font-medium uppercase tracking-label text-muted">
              Question pool
            </p>
            <p
              v-if="props.course.examEnabled"
              class="mt-1 text-sm tabular-nums"
              data-testid="exam-pool-summary"
            >
              {{ props.course.examPoolSize }} of at least {{ props.course.examPoolMinimum }} questions in the pool
              ({{ props.course.examQuestionsPerTry }} per try).
            </p>
            <p
              v-else
              class="mt-1 text-sm tabular-nums"
              data-testid="exam-pool-summary"
            >
              {{ props.course.examPoolSize }} {{ props.course.examPoolSize === 1 ? "question" : "questions" }} saved. They are kept if you turn the exam on later.
            </p>
          </div>
          <UButton
            color="neutral"
            variant="outline"
            icon="i-lucide-list-checks"
            :to="`/author/courses/${props.course.id}/exam`"
            class="max-sm:w-full max-sm:justify-center"
          >
            {{ props.readOnly ? "See the exam questions" : "Edit the exam questions" }}
          </UButton>
        </div>
        <UProgress
          v-if="props.course.examEnabled"
          class="mt-4"
          :model-value="poolPercent"
          :color="poolPercent < 100 ? 'secondary' : 'success'"
          size="sm"
          aria-label="Exam pool filled"
          data-testid="exam-pool-bar"
        />
      </div>
    </div>
  </section>
</template>
