<script setup lang="ts">
import { COURSE_FILE_SIZE_WORDS } from "~/utils/course-file";
import { checkCourseFile } from "~/features/course-format/utils/check-file";
import type { CourseCheckAnswer } from "~/features/course-format/utils/check-file";

// "Check a file" on the public course format page: pick a course .zip, see every problem an import would refuse it for.
// The file goes to the public check (no account, nothing stored). The result sits in a polite live region, so a screen
// reader hears it when it arrives and nothing interrupts the visitor.

const file = ref<File | null>(null);
const checking = ref(false);
const answer = ref<CourseCheckAnswer | null>(null);
const failure = ref<string | null>(null);
// Unused files are only worth listing for a file that passes: while a problem stops the check early, "unused" can include files it never got to.
const ignoredCount = computed(() => (answer.value?.ok ? answer.value.ignoredFiles.length + (answer.value.moreIgnoredFiles ?? 0) : 0));
const problemCount = computed(() => (answer.value?.problems.length ?? 0) + (answer.value?.moreProblems ?? 0));

// A new file starts a new check: the answer to the old one no longer applies.
watch(file, () => {
  answer.value = null;
  failure.value = null;
});

async function check() {
  if (!file.value || checking.value) return;
  checking.value = true;
  answer.value = null;
  failure.value = null;
  const result = await checkCourseFile({ file: file.value });
  if (result.ok) answer.value = result.answer;
  else failure.value = result.message;
  checking.value = false;
}
</script>

<template>
  <div class="space-y-3">
    <UFileUpload
      v-model="file"
      accept=".zip"
      icon="i-lucide-file-archive"
      label="Drop a .zip here or choose one"
      :description="`A course file, up to ${COURSE_FILE_SIZE_WORDS}. Nothing is stored, and no account is needed.`"
      :file-image="false"
      :disabled="checking"
      class="w-full"
      data-testid="course-check-file"
    />
    <UButton
      :loading="checking"
      :disabled="!file"
      data-testid="course-check-submit"
      @click="check"
    >
      Check file
    </UButton>

    <div
      aria-live="polite"
      class="space-y-3"
      data-testid="course-check-result"
    >
      <UAlert
        v-if="failure"
        color="error"
        variant="subtle"
        :title="failure"
      />
      <template v-else-if="answer?.ok">
        <UAlert
          color="success"
          variant="subtle"
          title="No problems. This file can be imported."
          :description="answer.course ? `“${answer.course.title}”: ${answer.course.sections} sections, ${answer.course.lessons} lessons, ${answer.course.questions} questions, ${answer.course.images} images.` : undefined"
        />
      </template>
      <template v-else-if="answer">
        <UAlert
          color="warning"
          variant="subtle"
          :title="`${problemCount} ${problemCount === 1 ? 'problem' : 'problems'} to fix`"
        />
        <CourseProblemList
          :problems="answer.problems"
          :more-problems="answer.moreProblems ?? 0"
        />
      </template>
      <p
        v-if="answer?.ok && ignoredCount > 0"
        class="text-sm text-muted"
        data-testid="course-check-ignored"
      >
        {{ ignoredCount }} {{ ignoredCount === 1 ? "file is" : "files are" }} in the zip but not used by the course: {{ answer.ignoredFiles.join(", ") }}{{ answer.moreIgnoredFiles ? `, and ${answer.moreIgnoredFiles} more` : "" }}.
      </p>
    </div>
  </div>
</template>
