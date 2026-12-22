<script setup lang="ts">
import { QUIZ_TYPED_ANSWER_MAX } from "#shared/quizzes";
import type { LearnerQuestion, QuizDraftEntry } from "~/features/learn/utils/quiz-answers";

// The input for one question of a lesson quiz or a final exam try, in the shape of its type. It holds no state: the
// page keeps the draft and decides when to send it (the quiz on submit, the exam on every change).

const props = defineProps<{
  question: LearnerQuestion;
  entry: QuizDraftEntry | undefined;
  disabled?: boolean;
}>();

const emit = defineEmits<{ "update:entry": [entry: QuizDraftEntry] }>();

const TRUE_FALSE_ITEMS = [{ label: "True", value: "true" }, { label: "False", value: "false" }];

function choiceItems(question: Extract<LearnerQuestion, { choices: unknown }>) {
  return question.choices.map((choice) => ({ label: choice.text, value: choice.id }));
}

function entryOf<T extends QuizDraftEntry["type"]>(type: T) {
  return props.entry?.type === type ? (props.entry as Extract<QuizDraftEntry, { type: T }>) : undefined;
}

interface SetMatchOptions {
  leftId: string;
  rightId: string;
}

function setMatch(options: SetMatchOptions) {
  const { leftId, rightId } = options;
  emit("update:entry", { type: "matching", pairs: { ...(entryOf("matching")?.pairs ?? {}), [leftId]: rightId } });
}

interface MoveOptions {
  index: number;
  by: -1 | 1;
}

function move(options: MoveOptions) {
  const { index, by } = options;
  const entry = entryOf("ordering");
  if (!entry) return;
  const items = [...entry.itemIds];
  const target = index + by;
  if (target < 0 || target >= items.length) return;
  [items[index], items[target]] = [items[target]!, items[index]!];
  emit("update:entry", { type: "ordering", itemIds: items });
}

interface ItemTextOptions {
  question: Extract<LearnerQuestion, { type: "ordering" }>;
  id: string;
}

function itemText(options: ItemTextOptions) {
  const { question, id } = options;
  return question.items.find((item) => item.id === id)?.text ?? "";
}
</script>

<template>
  <fieldset :disabled="disabled">
    <URadioGroup
      v-if="question.type === 'single'"
      :model-value="entryOf('single')?.choiceId"
      :items="choiceItems(question)"
      variant="card"
      @update:model-value="(value) => emit('update:entry', { type: 'single', choiceId: String(value) })"
    />
    <UCheckboxGroup
      v-else-if="question.type === 'multi'"
      :model-value="entryOf('multi')?.choiceIds ?? []"
      :items="choiceItems(question)"
      variant="card"
      @update:model-value="(value) => emit('update:entry', { type: 'multi', choiceIds: (value as string[]).map(String) })"
    />
    <URadioGroup
      v-else-if="question.type === 'true_false'"
      :model-value="entryOf('true_false')?.value"
      :items="TRUE_FALSE_ITEMS"
      variant="card"
      orientation="horizontal"
      @update:model-value="(value) => emit('update:entry', { type: 'true_false', value: String(value) as 'true' | 'false' })"
    />
    <UInput
      v-else-if="question.type === 'fill_blank'"
      :model-value="entryOf('fill_blank')?.text ?? ''"
      :maxlength="QUIZ_TYPED_ANSWER_MAX"
      placeholder="Your answer"
      aria-label="Your answer"
      class="w-full max-w-sm"
      @update:model-value="(value) => emit('update:entry', { type: 'fill_blank', text: String(value) })"
    />
    <div
      v-else-if="question.type === 'matching'"
      class="space-y-2"
    >
      <div
        v-for="left in question.left"
        :key="left.id"
        class="grid items-center gap-2 sm:grid-cols-[1fr_16rem]"
      >
        <span>{{ left.text }}</span>
        <USelect
          :model-value="entryOf('matching')?.pairs[left.id]"
          :items="question.right.map((right) => ({ label: right.text, value: right.id }))"
          placeholder="Choose a match"
          :aria-label="`Match for ${left.text}`"
          @update:model-value="(value) => setMatch({ leftId: left.id, rightId: String(value) })"
        />
      </div>
    </div>
    <ol
      v-else-if="question.type === 'ordering'"
      class="space-y-2"
    >
      <li
        v-for="(itemId, position) in entryOf('ordering')?.itemIds ?? []"
        :key="itemId"
        class="flex items-center gap-2 border border-default px-3 py-2"
        data-testid="ordering-item"
      >
        <span class="w-6 text-sm text-muted">{{ position + 1 }}.</span>
        <span class="flex-1">{{ itemText({ question, id: itemId }) }}</span>
        <UButton
          icon="i-lucide-arrow-up"
          color="neutral"
          variant="ghost"
          size="sm"
          :disabled="disabled || position === 0"
          :aria-label="`Move ${itemText({ question, id: itemId })} up`"
          @click="move({ index: position, by: -1 })"
        />
        <UButton
          icon="i-lucide-arrow-down"
          color="neutral"
          variant="ghost"
          size="sm"
          :disabled="disabled || position === question.items.length - 1"
          :aria-label="`Move ${itemText({ question, id: itemId })} down`"
          @click="move({ index: position, by: 1 })"
        />
      </li>
    </ol>
  </fieldset>
</template>
