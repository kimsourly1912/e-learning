<script setup lang="ts">
import type { FormError } from "@nuxt/ui";
import type { QuestionInput, QuestionType } from "#shared/questions";
import {
  BLANK_ANSWERS_MAX,
  CHOICES_MAX,
  CHOICES_MIN,
  QUESTION_EXPLANATION_MAX,
  QUESTION_PROMPT_MAX,
  QUESTION_TYPE_LABELS,
  QUESTION_TYPES,
} from "#shared/questions";
import { draftFrom, emptyDraft, firstProblem, toQuestionInput } from "./question-draft";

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
  submitLabel?: string;
}>();
const emit = defineEmits<{ save: [question: QuestionInput, sectionId: string | undefined]; cancel: [] }>();

const draft = reactive(props.initial ? draftFrom(props.initial) : emptyDraft());
const sectionId = ref(props.initialSectionId ?? props.sectionItems?.[0]?.value);
const showProblem = ref(false);

const typeItems = QUESTION_TYPES.map((type) => ({ label: QUESTION_TYPE_LABELS[type], value: type }));
const question = computed(() => toQuestionInput(draft, { withExplanation: props.pool === "lesson" }));
const problem = computed(() => firstProblem(question.value));

function setType(type: QuestionType) {
  draft.type = type;
  // Single choice keeps one correct choice: the first one marked, or the first choice.
  if (type === "single") {
    const first = Math.max(0, draft.choices.findIndex((choice) => choice.correct));
    draft.choices.forEach((choice, index) => (choice.correct = index === first));
  }
}

function markCorrect(index: number, value: boolean) {
  if (draft.type === "single") draft.choices.forEach((choice, other) => (choice.correct = other === index));
  else if (draft.choices[index]) draft.choices[index].correct = value;
}

function moveItem(index: number, offset: number) {
  const [item] = draft.items.splice(index, 1);
  if (item !== undefined) draft.items.splice(index + offset, 0, item);
}

// The draft has a different shape from the server's questionInputSchema, so the form checks the question built from
// it (firstProblem runs that schema). The first problem shows under the form and stays live once a save was tried.
function validateQuestion(): FormError[] {
  return problem.value ? [{ message: problem.value }] : [];
}

function submit() {
  emit("save", question.value, props.pool === "exam" ? sectionId.value : undefined);
}
</script>

<template>
  <UForm
    :state="draft"
    :validate="validateQuestion"
    :validate-on="[]"
    :loading-auto="false"
    class="space-y-4"
    data-testid="question-form"
    @submit="submit"
    @error="showProblem = true"
  >
    <div class="flex flex-wrap gap-3">
      <UFormField label="Type">
        <USelect
          :model-value="draft.type"
          :items="typeItems"
          class="w-48"
          aria-label="Question type"
          @update:model-value="(value) => setType(value as QuestionType)"
        />
      </UFormField>
      <UFormField
        v-if="props.pool === 'exam' && props.sectionItems"
        label="Section it tests"
        help="Learners who fail see their score per section."
      >
        <USelect
          v-model="sectionId"
          :items="props.sectionItems"
          class="w-56"
          aria-label="Section"
        />
      </UFormField>
    </div>

    <UFormField :label="draft.type === 'fill_blank' ? 'Sentence or question (show the blank as ___)' : 'Question'">
      <UTextarea
        v-model="draft.prompt"
        :maxlength="QUESTION_PROMPT_MAX"
        :rows="2"
        class="w-full"
        aria-label="Question"
      />
    </UFormField>

    <div
      v-if="draft.type === 'single' || draft.type === 'multi'"
      class="space-y-2"
    >
      <p class="text-sm font-medium">
        Choices <span class="font-normal text-muted">({{ draft.type === "single" ? "mark the one correct choice" : "mark every correct choice" }})</span>
      </p>
      <div
        v-for="(choice, index) in draft.choices"
        :key="index"
        class="flex items-center gap-2"
      >
        <UCheckbox
          :model-value="choice.correct"
          :aria-label="`Choice ${index + 1} is correct`"
          @update:model-value="(value) => markCorrect(index, value === true)"
        />
        <UInput
          v-model="choice.text"
          :placeholder="`Choice ${index + 1}`"
          maxlength="300"
          class="flex-1"
        />
        <UButton
          v-if="draft.choices.length > CHOICES_MIN"
          type="button"
          size="xs"
          variant="ghost"
          color="error"
          icon="i-lucide-trash-2"
          aria-label="Remove choice"
          @click="draft.choices.splice(index, 1)"
        />
      </div>
      <UButton
        v-if="draft.choices.length < CHOICES_MAX"
        type="button"
        size="xs"
        variant="ghost"
        icon="i-lucide-plus"
        @click="draft.choices.push({ text: '', correct: false })"
      >
        Add a choice
      </UButton>
    </div>

    <UFormField
      v-else-if="draft.type === 'true_false'"
      label="The statement is"
    >
      <USelect
        :model-value="draft.correct ? 'true' : 'false'"
        :items="[{ label: 'True', value: 'true' }, { label: 'False', value: 'false' }]"
        class="w-32"
        aria-label="Correct answer"
        @update:model-value="(value) => (draft.correct = value === 'true')"
      />
    </UFormField>

    <div
      v-else-if="draft.type === 'fill_blank'"
      class="space-y-2"
    >
      <p class="text-sm font-medium">
        Accepted answers <span class="font-normal text-muted">(case and extra spaces are ignored)</span>
      </p>
      <div
        v-for="(_, index) in draft.acceptedAnswers"
        :key="index"
        class="flex items-center gap-2"
      >
        <UInput
          v-model="draft.acceptedAnswers[index]"
          :placeholder="`Answer ${index + 1}`"
          maxlength="100"
          class="flex-1"
        />
        <UButton
          v-if="draft.acceptedAnswers.length > 1"
          type="button"
          size="xs"
          variant="ghost"
          color="error"
          icon="i-lucide-trash-2"
          aria-label="Remove answer"
          @click="draft.acceptedAnswers.splice(index, 1)"
        />
      </div>
      <UButton
        v-if="draft.acceptedAnswers.length < BLANK_ANSWERS_MAX"
        type="button"
        size="xs"
        variant="ghost"
        icon="i-lucide-plus"
        @click="draft.acceptedAnswers.push('')"
      >
        Add an answer
      </UButton>
    </div>

    <div
      v-else-if="draft.type === 'matching'"
      class="space-y-2"
    >
      <p class="text-sm font-medium">
        Pairs <span class="font-normal text-muted">(learners see the right column mixed up)</span>
      </p>
      <div
        v-for="(pair, index) in draft.pairs"
        :key="index"
        class="flex items-center gap-2"
      >
        <UInput
          v-model="pair.left"
          :placeholder="`Item ${index + 1}`"
          maxlength="200"
          class="flex-1"
        />
        <span class="text-muted">↔</span>
        <UInput
          v-model="pair.right"
          placeholder="Its match"
          maxlength="200"
          class="flex-1"
        />
        <UButton
          v-if="draft.pairs.length > CHOICES_MIN"
          type="button"
          size="xs"
          variant="ghost"
          color="error"
          icon="i-lucide-trash-2"
          aria-label="Remove pair"
          @click="draft.pairs.splice(index, 1)"
        />
      </div>
      <UButton
        v-if="draft.pairs.length < CHOICES_MAX"
        type="button"
        size="xs"
        variant="ghost"
        icon="i-lucide-plus"
        @click="draft.pairs.push({ left: '', right: '' })"
      >
        Add a pair
      </UButton>
    </div>

    <div
      v-else-if="draft.type === 'ordering'"
      class="space-y-2"
    >
      <p class="text-sm font-medium">
        Steps in the correct order <span class="font-normal text-muted">(learners see them mixed up)</span>
      </p>
      <div
        v-for="(_, index) in draft.items"
        :key="index"
        class="flex items-center gap-2"
      >
        <span class="w-6 text-right text-sm text-muted">{{ index + 1 }}.</span>
        <UInput
          v-model="draft.items[index]"
          :placeholder="`Step ${index + 1}`"
          maxlength="200"
          class="flex-1"
        />
        <UButton
          type="button"
          size="xs"
          variant="ghost"
          icon="i-lucide-arrow-up"
          aria-label="Move step up"
          :disabled="index === 0"
          @click="moveItem(index, -1)"
        />
        <UButton
          type="button"
          size="xs"
          variant="ghost"
          icon="i-lucide-arrow-down"
          aria-label="Move step down"
          :disabled="index === draft.items.length - 1"
          @click="moveItem(index, 1)"
        />
        <UButton
          v-if="draft.items.length > CHOICES_MIN"
          type="button"
          size="xs"
          variant="ghost"
          color="error"
          icon="i-lucide-trash-2"
          aria-label="Remove step"
          @click="draft.items.splice(index, 1)"
        />
      </div>
      <UButton
        v-if="draft.items.length < CHOICES_MAX"
        type="button"
        size="xs"
        variant="ghost"
        icon="i-lucide-plus"
        @click="draft.items.push('')"
      >
        Add a step
      </UButton>
    </div>

    <UFormField
      v-if="props.pool === 'lesson'"
      label="Explanation (optional)"
      help="Shown to the learner after each try."
    >
      <UTextarea
        v-model="draft.explanation"
        :maxlength="QUESTION_EXPLANATION_MAX"
        :rows="2"
        class="w-full"
        aria-label="Explanation"
      />
    </UFormField>

    <p
      v-if="showProblem && problem"
      class="text-sm text-error"
      data-testid="question-problem"
    >
      {{ problem }}
    </p>

    <div class="flex gap-2">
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
