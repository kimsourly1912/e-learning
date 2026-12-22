<script setup lang="ts">
import type { FormError, FormErrorEvent } from "@nuxt/ui";
import { useMediaQuery } from "@vueuse/core";
import { VueDraggable } from "vue-draggable-plus";
import type { QuestionInput, QuestionType } from "#shared/questions";
import {
  BLANK_ANSWERS_MAX,
  CHOICES_MAX,
  CHOICES_MIN,
  ITEM_TEXT_MAX,
  QUESTION_EXPLANATION_MAX,
  QUESTION_PROMPT_MAX,
  QUESTION_TYPE_LABELS,
  QUESTION_TYPES,
} from "#shared/questions";
import { draftFrom, emptyDraft, firstProblem, questionProblems, toQuestionInput } from "~/features/authoring/utils/question-draft";

// One question's form, for all 6 types. Lesson quiz questions have an explanation (shown after a try); exam
// questions don't. An exam question also picks the section it tests. The form never saves by itself: it emits
// `save` with the question, and the parent calls the server.

const props = defineProps<{
  initial?: QuestionInput;
  pool: "lesson" | "exam";
  /** Exam questions only: the course's live sections. */
  sectionItems?: { label: string; value: string }[];
  initialSectionId?: string;
  saving?: boolean;
  /** Links an exam dialog's footer to this form. */
  formId?: string;
  saveBlocked?: boolean;
  submitLabel?: string;
}>();
const emit = defineEmits<{ save: [question: QuestionInput, sectionId: string | undefined]; cancel: [] }>();

const draft = reactive(props.initial ? draftFrom(props.initial) : emptyDraft());
const sectionId = ref(props.initialSectionId ?? props.sectionItems?.[0]?.value);
const showProblem = ref(false);
const form = useTemplateRef("form");
const fields = useTemplateRef("fields");
const answerGroupId = useId();
const movedStep = ref("");
const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
let nextStepId = draft.items.length;
const exam = computed(() => props.pool === "exam");
const initialDraft = JSON.stringify(draft);
const startingSection = sectionId.value;
const dirty = computed(() => sectionId.value !== startingSection || JSON.stringify(draft) !== initialDraft);
defineExpose({ dirty });

const typeItems = QUESTION_TYPES.map((type) => ({ label: QUESTION_TYPE_LABELS[type], value: type }));
const question = computed(() => toQuestionInput({ draft, withExplanation: !exam.value }));
const problem = computed(() => firstProblem(question.value));

function setType(type: QuestionType) {
  draft.type = type;
  // Single choice keeps one correct choice: the first one marked, or the first choice.
  if (type === "single") {
    const first = Math.max(0, draft.choices.findIndex((choice) => choice.correct));
    draft.choices.forEach((choice, index) => (choice.correct = index === first));
  }
}

interface MarkCorrectOptions {
  index: number;
  value: boolean;
}

function markCorrect(options: MarkCorrectOptions) {
  const { index, value } = options;
  if (draft.type === "single") draft.choices.forEach((choice, other) => (choice.correct = other === index));
  else if (draft.choices[index]) draft.choices[index].correct = value;
}

interface StepMove { oldIndex?: number; newIndex?: number }

function announceStepMove(move: StepMove) {
  const { oldIndex, newIndex } = move;
  if (oldIndex === undefined || newIndex === undefined || oldIndex === newIndex) return;
  movedStep.value = `Step ${oldIndex + 1} moved to position ${newIndex + 1} of ${draft.items.length}.`;
}

interface StepKeyOptions { event: KeyboardEvent; index: number }

async function moveStepWithKey(options: StepKeyOptions) {
  const { event, index } = options;
  const offset = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
  if (!offset || props.saving) return;
  event.preventDefault();
  const step = draft.items[index];
  const destination = index + offset;
  if (!step || destination < 0 || destination >= draft.items.length) return;
  draft.items.splice(index, 1);
  draft.items.splice(destination, 0, step);
  announceStepMove({ oldIndex: index, newIndex: destination });
  await nextTick();
  document.getElementById(`${answerGroupId}-handle-${step.id}`)?.focus();
}

function addStep() {
  draft.items.push({ id: nextStepId++, text: "" });
}

// The draft has a different shape from the shared schema. Validate the question built from it.
function validateQuestion(): FormError[] {
  if (!exam.value) return problem.value ? [{ message: problem.value }] : [];
  const errors = questionProblems(question.value);
  if (!props.sectionItems?.some((section) => section.value === sectionId.value)) {
    errors.unshift({ name: "sectionId", message: "Choose a section for this question." });
  }
  return errors;
}

async function showErrors(event: FormErrorEvent) {
  showProblem.value = true;
  if (!exam.value) return;
  await nextTick();
  const first = event.errors[0];
  if (!first) return;
  const input = first.id && document.getElementById(first.id);
  const group = fields.value?.querySelector<HTMLElement>(`[data-question-group="${first.name}"]`);
  (input || group)?.focus();
}

function submit() {
  if (props.saving || props.saveBlocked) return;
  emit("save", question.value, exam.value ? sectionId.value : undefined);
}

watch([draft, sectionId, () => props.sectionItems], () => {
  if (exam.value && showProblem.value) void form.value?.validate({ silent: true });
}, { deep: true });
</script>

<template>
  <UForm
    :id="props.formId"
    ref="form"
    :state="draft"
    :validate="validateQuestion"
    :validate-on="[]"
    :loading-auto="false"
    :disabled="exam && props.saving"
    class="space-y-4"
    data-testid="question-form"
    @submit="submit"
    @error="showErrors"
  >
    <fieldset
      ref="fields"
      class="min-w-0 space-y-4"
      :disabled="exam && props.saving"
    >
      <div :class="exam ? 'grid min-w-0 gap-3 sm:grid-cols-2' : 'flex flex-wrap gap-3'">
        <UFormField label="Type" name="type" class="min-w-0">
          <USelect
            :model-value="draft.type"
            :items="typeItems"
            :class="exam ? 'w-full min-w-0' : 'w-48'"
            aria-label="Question type"
            @update:model-value="(value) => setType(value as QuestionType)"
          />
        </UFormField>
        <UFormField
          v-if="exam && props.sectionItems"
          label="Section it tests"
          name="sectionId"
          help="Learners who fail see their score per section."
          class="min-w-0"
        >
          <USelect
            v-model="sectionId"
            :items="props.sectionItems"
            class="w-full min-w-0"
            placeholder="Choose a section"
            aria-label="Section"
          />
        </UFormField>
      </div>

      <UFormField
        :label="draft.type === 'fill_blank' ? 'Sentence or question (show the blank as ___)' : 'Question'"
        name="prompt"
      >
        <AutoTextarea
          v-model="draft.prompt"
          :maxlength="QUESTION_PROMPT_MAX"
          :rows="1"
          :maxrows="8"
          class="w-full"
          aria-label="Question"
        />
      </UFormField>

      <UFormField
        v-if="draft.type === 'single' || draft.type === 'multi'"
        name="choices"
        role="group"
        :aria-labelledby="answerGroupId"
        tabindex="-1"
        data-question-group="choices"
        class="space-y-2"
      >
        <p :id="answerGroupId" class="mb-2 text-sm font-medium">
          Choices <span class="font-normal text-muted">({{ draft.type === "single" ? "mark the one correct choice" : "mark every correct choice" }})</span>
        </p>
        <div class="space-y-2">
          <div
            v-for="(choice, index) in draft.choices"
            :key="index"
            class="flex gap-2"
          >
            <UFormField :name="`choices.${index}.correct`" class="mt-2 shrink-0">
              <UCheckbox
                :model-value="choice.correct"
                :aria-label="`Choice ${index + 1} is correct`"
                @update:model-value="(value) => markCorrect({ index, value: value === true })"
              />
            </UFormField>
            <UFormField :name="`choices.${index}.text`" class="min-w-0 flex-1">
              <UInput
                v-model="choice.text"
                :aria-label="`Choice ${index + 1}`"
                :placeholder="`Choice ${index + 1}`"
                maxlength="300"
                class="w-full"
              />
            </UFormField>
            <UButton
              v-if="draft.choices.length > CHOICES_MIN"
              type="button"
              variant="ghost"
              color="error"
              icon="i-lucide-trash-2"
              :aria-label="`Remove choice ${index + 1}`"
              class="self-start"
              @click="draft.choices.splice(index, 1)"
            />
          </div>
          <UButton
            v-if="draft.choices.length < CHOICES_MAX"
            type="button"
            variant="ghost"
            icon="i-lucide-plus"
            @click="draft.choices.push({ text: '', correct: false })"
          >
            Add a choice
          </UButton>
        </div>
      </UFormField>

      <UFormField
        v-else-if="draft.type === 'true_false'"
        label="The statement is"
        name="correct"
      >
        <USelect
          :model-value="draft.correct ? 'true' : 'false'"
          :items="[{ label: 'True', value: 'true' }, { label: 'False', value: 'false' }]"
          class="w-32"
          aria-label="Correct answer"
          @update:model-value="(value) => (draft.correct = value === 'true')"
        />
      </UFormField>

      <UFormField
        v-else-if="draft.type === 'fill_blank'"
        name="acceptedAnswers"
        role="group"
        :aria-labelledby="answerGroupId"
        tabindex="-1"
        data-question-group="acceptedAnswers"
        class="space-y-2"
      >
        <p :id="answerGroupId" class="mb-2 text-sm font-medium">
          Accepted answers <span class="font-normal text-muted">(case and extra spaces are ignored)</span>
        </p>
        <div class="space-y-2">
          <div
            v-for="(_, index) in draft.acceptedAnswers"
            :key="index"
            class="flex gap-2"
          >
            <UFormField :name="`acceptedAnswers.${index}`" class="min-w-0 flex-1">
              <UInput
                v-model="draft.acceptedAnswers[index]"
                :aria-label="`Answer ${index + 1}`"
                :placeholder="`Answer ${index + 1}`"
                maxlength="100"
                class="w-full"
              />
            </UFormField>
            <UButton
              v-if="draft.acceptedAnswers.length > 1"
              type="button"
              variant="ghost"
              color="error"
              icon="i-lucide-trash-2"
              :aria-label="`Remove answer ${index + 1}`"
              class="self-start"
              @click="draft.acceptedAnswers.splice(index, 1)"
            />
          </div>
          <UButton
            v-if="draft.acceptedAnswers.length < BLANK_ANSWERS_MAX"
            type="button"
            variant="ghost"
            icon="i-lucide-plus"
            @click="draft.acceptedAnswers.push('')"
          >
            Add an answer
          </UButton>
        </div>
      </UFormField>

      <UFormField
        v-else-if="draft.type === 'matching'"
        name="pairs"
        role="group"
        :aria-labelledby="answerGroupId"
        tabindex="-1"
        data-question-group="pairs"
        class="space-y-2"
      >
        <p :id="answerGroupId" class="mb-2 text-sm font-medium">
          Pairs <span class="font-normal text-muted">(learners see the right column mixed up)</span>
        </p>
        <div class="space-y-2">
          <div
            v-for="(pair, index) in draft.pairs"
            :key="index"
            class="flex gap-2"
          >
            <div
              class="grid min-w-0 flex-1 gap-2"
              :class="exam ? 'sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]' : 'grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]'"
            >
              <UFormField :name="`pairs.${index}.left`" class="min-w-0">
                <UInput
                  v-model="pair.left"
                  :placeholder="`Item ${index + 1}`"
                  :aria-label="`Item ${index + 1}`"
                  maxlength="200"
                  class="w-full"
                />
              </UFormField>
              <span class="pt-2 text-muted" :class="exam && 'hidden sm:block'" aria-hidden="true">↔</span>
              <UFormField :name="`pairs.${index}.right`" class="min-w-0">
                <UInput
                  v-model="pair.right"
                  placeholder="Its match"
                  :aria-label="`Match for item ${index + 1}`"
                  maxlength="200"
                  class="w-full"
                />
              </UFormField>
            </div>
            <UButton
              v-if="draft.pairs.length > CHOICES_MIN"
              type="button"
              variant="ghost"
              color="error"
              icon="i-lucide-trash-2"
              :aria-label="`Remove pair ${index + 1}`"
              class="self-start"
              @click="draft.pairs.splice(index, 1)"
            />
          </div>
          <UButton
            v-if="draft.pairs.length < CHOICES_MAX"
            type="button"
            variant="ghost"
            icon="i-lucide-plus"
            @click="draft.pairs.push({ left: '', right: '' })"
          >
            Add a pair
          </UButton>
        </div>
      </UFormField>

      <UFormField
        v-else-if="draft.type === 'ordering'"
        name="items"
        role="group"
        :aria-labelledby="answerGroupId"
        tabindex="-1"
        data-question-group="items"
        class="space-y-2"
      >
        <p :id="answerGroupId" class="text-sm font-medium">
          Steps in the correct order <span class="font-normal text-muted">(learners see them mixed up)</span>
        </p>
        <p :id="`${answerGroupId}-instructions`" class="mb-2 text-sm text-muted">
          Drag the handles to reorder the steps.
          <span class="sr-only">With a handle focused, press the up or down arrow key to move it.</span>
        </p>
        <VueDraggable
          v-model="draft.items"
          target=".question-step-list"
          handle="[data-step-handle]"
          ghost-class="opacity-40"
          :animation="reducedMotion ? 0 : 150"
          :disabled="props.saving"
          @end="announceStepMove"
        >
          <TransitionGroup tag="ol" name="question-step" class="question-step-list grid gap-1">
            <li
              v-for="(step, index) in draft.items"
              :key="step.id"
              class="flex items-start gap-1"
            >
              <UButton
                :id="`${answerGroupId}-handle-${step.id}`"
                data-step-handle
                type="button"
                color="neutral"
                variant="ghost"
                icon="i-lucide-grip-vertical"
                class="shrink-0 cursor-grab touch-none tabular-nums active:cursor-grabbing"
                :label="String(index + 1)"
                :aria-label="`Move step ${index + 1}`"
                :aria-describedby="`${answerGroupId}-instructions`"
                :disabled="props.saving"
                @keydown="moveStepWithKey({ event: $event, index })"
              />
              <UFormField :key="index" :name="`items.${index}`" class="min-w-0 flex-1">
                <UInput
                  v-model="step.text"
                  :aria-label="`Step ${index + 1}`"
                  :placeholder="`Step ${index + 1}`"
                  :maxlength="ITEM_TEXT_MAX"
                  class="w-full"
                />
              </UFormField>
              <UButton
                v-if="draft.items.length > CHOICES_MIN"
                type="button"
                variant="ghost"
                color="error"
                icon="i-lucide-trash-2"
                :aria-label="`Remove step ${index + 1}`"
                @click="draft.items.splice(index, 1)"
              />
            </li>
          </TransitionGroup>
        </VueDraggable>
        <UButton
          v-if="draft.items.length < CHOICES_MAX"
          type="button"
          variant="ghost"
          icon="i-lucide-plus"
          class="mt-1"
          @click="addStep"
        >
          Add a step
        </UButton>
        <span role="status" class="sr-only">{{ movedStep }}</span>
      </UFormField>

      <UFormField
        v-if="props.pool === 'lesson'"
        label="Explanation (optional)"
        name="explanation"
        help="Shown to the learner after each try."
      >
        <AutoTextarea
          v-model="draft.explanation"
          :maxlength="QUESTION_EXPLANATION_MAX"
          :rows="2"
          :maxrows="8"
          class="w-full"
          aria-label="Explanation"
        />
      </UFormField>
    </fieldset>

    <p
      v-if="!exam && showProblem && problem"
      class="text-sm text-error"
      data-testid="question-problem"
    >
      {{ problem }}
    </p>

    <div v-if="!props.formId" class="flex gap-2">
      <UButton
        type="submit"
        :loading="props.saving"
      >
        {{ props.submitLabel ?? "Save question" }}
      </UButton>
      <UButton
        type="button"
        variant="ghost"
        color="neutral"
        @click="emit('cancel')"
      >
        Cancel
      </UButton>
    </div>
  </UForm>
</template>

<style scoped>
@media (prefers-reduced-motion: no-preference) {
  .question-step-move {
    transition: transform 180ms ease;
  }
}
</style>
