<script setup lang="ts">
import * as v from "valibot";
import type { FormSubmitEvent } from "@nuxt/ui";
import { LESSON_FORMAT_CHECK_MAX_BYTES, LESSON_PROBLEM_FIXES } from "#shared/documents/lesson-file";
import { checkLessonFile, fileBytes } from "~/features/lesson-format/utils/check-file";
import type { FormatCheckAnswer } from "~/features/lesson-format/utils/check-file";

// "Check a file" on the public format page: paste a lesson file, see every problem a save would refuse it for. The
// file goes to the public check (no account, nothing stored). The result sits in a polite live region, so a screen
// reader hears it when it arrives and nothing interrupts the visitor.

const schema = v.object({
  file: v.pipe(
    v.string(),
    v.check((file) => file.trim() !== "", "Paste a lesson file first"),
    v.check((file) => fileBytes(file) <= LESSON_FORMAT_CHECK_MAX_BYTES, "This file is too large to check (256 KB at most)"),
  ),
});
const state = reactive({ file: "" });
const checking = ref(false);
const answer = ref<FormatCheckAnswer | null>(null);
const failure = ref<string | null>(null);

async function check(event: FormSubmitEvent<v.InferOutput<typeof schema>>) {
  checking.value = true;
  answer.value = null;
  failure.value = null;
  const result = await checkLessonFile({ file: event.data.file });
  if (result.ok) answer.value = result.answer;
  else failure.value = result.message;
  checking.value = false;
}

/** Where a problem is: the element or field, what is wrong with it, and the line when the check knows it. */
function where(problem: FormatCheckAnswer["problems"][number]) {
  const parts = [problem.element];
  if (problem.detail) parts.push(problem.detail);
  return `${parts.join(" · ")}${problem.line === undefined ? "" : `, line ${problem.line}`}`;
}
</script>

<template>
  <UForm
    :schema="schema"
    :state="state"
    class="space-y-3"
    @submit="check"
  >
    <UFormField
      label="Lesson file"
      name="file"
      help="Paste the whole file, front matter first. Nothing is stored, and no account is needed."
    >
      <AutoTextarea
        v-model="state.file"
        :rows="10"
        :maxrows="24"
        class="w-full font-mono"
        spellcheck="false"
        data-testid="format-check-input"
      />
    </UFormField>
    <UButton
      type="submit"
      :loading="checking"
      data-testid="format-check-submit"
    >
      Check file
    </UButton>

    <div
      aria-live="polite"
      class="space-y-3"
      data-testid="format-check-result"
    >
      <UAlert
        v-if="failure"
        color="error"
        variant="subtle"
        :title="failure"
      />
      <UAlert
        v-else-if="answer?.ok"
        color="success"
        variant="subtle"
        title="No problems. This file can be imported and saved."
      />
      <template v-else-if="answer">
        <UAlert
          color="warning"
          variant="subtle"
          :title="`${answer.problems.length + (answer.moreProblems ?? 0)} ${answer.problems.length + (answer.moreProblems ?? 0) === 1 ? 'problem' : 'problems'} to fix`"
        />
        <ul class="space-y-2">
          <li
            v-for="(problem, index) in answer.problems"
            :key="index"
            class="border border-default bg-default p-3"
            data-testid="format-check-problem"
          >
            <p class="flex flex-wrap items-center gap-2 text-sm">
              <UBadge
                color="neutral"
                variant="outline"
                :label="problem.code"
              />
              <span class="text-muted">{{ where(problem) }}</span>
            </p>
            <p class="mt-1 text-sm">
              {{ LESSON_PROBLEM_FIXES[problem.code] }}
            </p>
          </li>
        </ul>
        <p
          v-if="answer.moreProblems"
          class="text-sm text-muted"
          data-testid="format-check-more"
        >
          and {{ answer.moreProblems }} more. Fix these first, then check again.
        </p>
      </template>
    </div>
  </UForm>
</template>
