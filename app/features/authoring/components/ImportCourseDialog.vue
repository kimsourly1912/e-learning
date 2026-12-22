<script setup lang="ts">
import { rpcErrorCode, useRpc } from "~/utils/rpc";
import { COURSE_FILE_SIZE_WORDS, courseFileProblem } from "~/utils/course-file";
import { IMPORT_OFFLINE_MESSAGE, importErrorMessage, importProblemsOf, isConnectionError } from "~/features/authoring/utils/course-import";
import type { ImportProblems } from "~/features/authoring/utils/course-import";
import { useAuthorErrors } from "~/features/authoring/composables/useAuthorErrors";
import { useImportNotes } from "~/features/authoring/composables/useImportNotice";

// "Import course" (M19, decision 0056): pick or drop a course file (.zip), send it, and open the new draft. The server
// checks everything and saves nothing when anything is wrong; then this lists every problem by file and the dialog stays
// open so a fixed file can be picked. Import stays disabled from the click until the page changes: one click, one draft.

const open = defineModel<boolean>("open", { required: true });

const { report } = useAuthorErrors();
const pendingNotes = useImportNotes();

const file = ref<File | null>(null);
const importing = ref(false);
const rejected = ref(false);
const problems = ref<ImportProblems | null>(null);
const failure = ref<string | null>(null);

const fileProblem = computed(() => (file.value ? courseFileProblem(file.value) : null));
const total = computed(() => (problems.value ? problems.value.problems.length + problems.value.moreProblems : 0));

// A new file starts a new try: the answer to the old one no longer applies.
watch(file, () => {
  problems.value = null;
  failure.value = null;
  rejected.value = false;
});

function updateOpen(next: boolean) {
  if (importing.value) return;
  open.value = next;
  if (!next) {
    file.value = null;
    problems.value = null;
    failure.value = null;
    rejected.value = false;
  }
}

async function submit() {
  if (!file.value || fileProblem.value || importing.value) return;
  importing.value = true;
  problems.value = null;
  failure.value = null;
  try {
    const result = await useRpc().course.import({ file: file.value });
    pendingNotes.value = { courseId: result.courseId, notes: result.notes };
    // Stays "importing" on success: the page is about to change, and a second click would make a second draft.
    await navigateTo(`/author/courses/${result.courseId}`);
  } catch (error) {
    importing.value = false;
    const found = importProblemsOf(error);
    const code = rpcErrorCode(error);
    if (found) problems.value = found;
    else if (importErrorMessage(code)) failure.value = importErrorMessage(code);
    else if (isConnectionError(error)) failure.value = IMPORT_OFFLINE_MESSAGE;
    else await report(error);
  }
}
</script>

<template>
  <UModal
    :open="open"
    title="Import a course"
    description="Upload a course file (.zip). It becomes a new draft only you can see. Nothing is published and no existing course changes."
    :dismissible="!importing"
    :close="!importing"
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
          :disabled="importing"
          :file-image="false"
          :file-delete="!importing"
          class="w-full"
          data-testid="course-import-file"
          @reject="rejected = true"
        />
        <p class="text-sm text-muted">
          Not sure how to write one?
          <NuxtLink
            to="/course-format"
            target="_blank"
            class="underline"
            data-testid="course-import-format-link"
          >Read the course file format</NuxtLink>.
        </p>

        <div
          aria-live="polite"
          class="space-y-3"
          data-testid="course-import-result"
        >
          <UAlert
            v-if="rejected"
            color="warning"
            variant="subtle"
            title="Only a .zip file can be imported."
          />
          <UAlert
            v-if="fileProblem"
            color="warning"
            variant="subtle"
            :title="fileProblem"
            data-testid="course-import-file-problem"
          />
          <UAlert
            v-if="failure"
            color="error"
            variant="subtle"
            :title="failure"
            data-testid="course-import-failure"
          />
          <template v-if="problems">
            <UAlert
              color="warning"
              variant="subtle"
              :title="`${total} ${total === 1 ? 'problem' : 'problems'} in this file. Nothing was imported.`"
              description="Fix the file, then choose it again."
              data-testid="course-import-problems-title"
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
        :disabled="importing"
        data-testid="course-import-cancel"
        @click="updateOpen(false)"
      >
        Cancel
      </UButton>
      <UButton
        icon="i-lucide-upload"
        :loading="importing"
        :disabled="!file || !!fileProblem || importing"
        data-testid="course-import-submit"
        @click="submit"
      >
        Import
      </UButton>
    </template>
  </UModal>
</template>
