<script setup lang="ts">
import type { CourseReplaceFromFileOutput } from "#shared/contracts/course";
import { rpcErrorCode, useRpc } from "~/utils/rpc";
import { COURSE_FILE_SIZE_WORDS, courseFileProblem } from "~/utils/course-file";
import { IMPORT_OFFLINE_MESSAGE, importProblemsOf, isConnectionError, replaceErrorMessage } from "~/features/authoring/utils/course-import";
import type { ImportProblems } from "~/features/authoring/utils/course-import";
import { useAuthorErrors } from "~/features/authoring/composables/useAuthorErrors";

// "Replace from course file" (M22, decision 0058): pick a course file (.zip) and send it with the version of the draft
// this page holds. The server checks everything and changes nothing when anything is wrong; then this lists every
// problem by file, like the import dialog, and stays open so a fixed file can be picked. The author has already been
// asked to confirm by the page. A draft is replaced in place. A course that has left draft (M23) gets the file in its
// private update, started if none is open: learners see nothing until the author publishes it. `version` is the
// course's version, which is the open update's while one is open, and `updateId` is that update's id (null for the course
// itself): each update counts its own versions, so both must come from the same course view. COURSE_NOT_DRAFT now only happens in a race (the
// draft was published in another tab while this was open).

const props = defineProps<{ courseId: string; version: number; updateId: string | null; draft: boolean }>();
const open = defineModel<boolean>("open", { required: true });
const emit = defineEmits<{
  /** The draft was replaced: the page loads the new course. */
  replaced: [result: CourseReplaceFromFileOutput];
  /** The page's copy of the course is out of date (409): it loads the latest one. */
  stale: [];
}>();

const { report } = useAuthorErrors();

const file = ref<File | null>(null);
const replacing = ref(false);
const rejected = ref(false);
const problems = ref<ImportProblems | null>(null);
const failure = ref<string | null>(null);
/** After 409 VERSION_CONFLICT: the next step is "Load the latest version". */
const conflict = ref(false);

const fileProblem = computed(() => (file.value ? courseFileProblem(file.value) : null));
const total = computed(() => (problems.value ? problems.value.problems.length + problems.value.moreProblems : 0));

watch(file, () => {
  problems.value = null;
  failure.value = null;
  rejected.value = false;
});

function reset() {
  file.value = null;
  problems.value = null;
  failure.value = null;
  rejected.value = false;
  conflict.value = false;
}

function updateOpen(next: boolean) {
  if (replacing.value) return;
  open.value = next;
  if (!next) reset();
}

function loadLatest() {
  conflict.value = false;
  failure.value = null;
  emit("stale");
}

async function submit() {
  if (!file.value || fileProblem.value || replacing.value) return;
  replacing.value = true;
  problems.value = null;
  failure.value = null;
  conflict.value = false;
  try {
    const result = await useRpc().course.replaceFromFile({
      id: props.courseId,
      expectedVersion: props.version,
      expectedUpdateId: props.updateId,
      file: file.value,
    });
    emit("replaced", result);
    open.value = false;
    reset();
  } catch (error) {
    const found = importProblemsOf(error);
    const code = rpcErrorCode(error);
    if (found) {
      problems.value = found;
    } else if (code === "VERSION_CONFLICT") {
      conflict.value = true;
      failure.value = replaceErrorMessage(code);
    } else if (code === "COURSE_NOT_DRAFT" || code === "COURSE_ARCHIVED" || code === "UPDATE_ALREADY_OPEN") {
      failure.value = replaceErrorMessage(code);
      emit("stale");
    } else if (replaceErrorMessage(code)) {
      failure.value = replaceErrorMessage(code);
    } else if (isConnectionError(error)) {
      failure.value = IMPORT_OFFLINE_MESSAGE;
    } else {
      await report(error);
    }
  } finally {
    replacing.value = false;
  }
}
</script>

<template>
  <UModal
    :open="open"
    title="Replace from course file"
    :description="draft
      ? 'Choose the course file (.zip) that replaces this draft. The course address stays the same.'
      : 'Choose the course file (.zip). It goes into this course\'s private update, and learners see nothing until you publish it. The course address stays the same.'"
    :dismissible="!replacing"
    :close="!replacing"
    :ui="{ footer: 'justify-end' }"
    @update:open="updateOpen"
  >
    <template #body>
      <div class="space-y-4">
        <UFileUpload
          v-model="file"
          accept=".zip"
          icon="i-lucide-file-archive"
          label="Drop a .zip here or choose one"
          :description="`A course file, up to ${COURSE_FILE_SIZE_WORDS}`"
          :disabled="replacing"
          :file-image="false"
          :file-delete="!replacing"
          class="w-full"
          data-testid="course-replace-file"
          @reject="rejected = true"
        />
        <p class="text-sm text-muted">
          Not sure how to write one?
          <NuxtLink
            to="/course-format"
            target="_blank"
            class="underline"
          >Read the course file format</NuxtLink>.
        </p>

        <div
          aria-live="polite"
          class="space-y-3"
          data-testid="course-replace-result"
        >
          <UAlert
            v-if="rejected"
            color="warning"
            variant="subtle"
            title="Only a .zip file can be used."
          />
          <UAlert
            v-if="fileProblem"
            color="warning"
            variant="subtle"
            :title="fileProblem"
          />
          <UAlert
            v-if="failure"
            :color="conflict ? 'warning' : 'error'"
            variant="subtle"
            :title="failure"
            data-testid="course-replace-failure"
          />
          <UButton
            v-if="conflict"
            color="warning"
            variant="outline"
            label="Load the latest version"
            data-testid="course-replace-load-latest"
            @click="loadLatest"
          />
          <template v-if="problems">
            <UAlert
              color="warning"
              variant="subtle"
              :title="`${total} ${total === 1 ? 'problem' : 'problems'} in this file. Nothing was replaced.`"
              description="Fix the file, then choose it again."
              data-testid="course-replace-problems-title"
            />
            <CourseProblemList
              :problems="problems.problems"
              :more-problems="problems.moreProblems"
            />
          </template>
        </div>
      </div>
    </template>

    <template #footer>
      <UButton
        color="neutral"
        variant="outline"
        :disabled="replacing"
        data-testid="course-replace-cancel"
        @click="updateOpen(false)"
      >
        Cancel
      </UButton>
      <UButton
        icon="i-lucide-replace"
        :loading="replacing"
        :disabled="!file || !!fileProblem || replacing || conflict"
        data-testid="course-replace-submit"
        @click="submit"
      >
        {{ draft ? "Replace draft" : "Replace in update" }}
      </UButton>
    </template>
  </UModal>
</template>
