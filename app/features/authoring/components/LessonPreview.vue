<script setup lang="ts">
import type { DocumentProblem, DocumentTree } from "#shared/documents";
import { LessonDocument } from "~/features/documents";
import { useRpc } from "~/utils/rpc";
import { documentProblemMessage } from "~/features/authoring/utils/messages";
import { useAuthorErrors } from "~/features/authoring/composables/useAuthorErrors";

// "Preview as learner" (decision 0053): the editor's current, unsaved text as the reader will show it. The server checks
// it exactly as a save does (lesson.previewDocument) and sends back the kept tree and every problem; nothing here
// decides what is allowed.

const props = defineProps<{
  lessonId: string;
  /** The editor's current Markdown, or null when the editor refused it (it marks the part to fix). */
  read: () => Promise<string | null>;
}>();
const open = defineModel<boolean>("open", { required: true });
const { messageFor } = useAuthorErrors();

// Shallow: the tree is read-only data, often large, and Vue's deep unwrapping would also mangle its recursive type.
const tree = shallowRef<DocumentTree | null>(null);
const problems = ref<DocumentProblem[]>([]);
const checking = ref(false);
const failure = ref<string | null>(null);
/** Each check gets a number, and only the newest answer is used (an older one can arrive later). */
let latest = 0;

async function check() {
  const run = ++latest;
  checking.value = true;
  failure.value = null;
  try {
    const text = await props.read();
    if (run !== latest) return;
    if (text === null) {
      tree.value = null;
      problems.value = [];
      failure.value = "Fix the part marked in the editor first, then preview again.";
      return;
    }
    if (text.trim() === "") {
      tree.value = null;
      problems.value = [];
      return;
    }
    const result = await useRpc().lesson.previewDocument({ id: props.lessonId, documentBody: text });
    if (run !== latest) return;
    tree.value = result.tree;
    problems.value = result.problems;
  } catch (error) {
    if (run === latest) failure.value = messageFor(error);
  } finally {
    if (run === latest) checking.value = false;
  }
}

watch(open, (value) => {
  if (value) void check();
});
</script>

<template>
  <UModal
    v-model:open="open"
    title="Preview as learner"
    description="What learners will see after you save."
    :ui="{ content: 'max-w-4xl' }"
  >
    <template #body>
      <div
        class="space-y-4"
        data-testid="lesson-preview"
      >
        <UAlert
          v-if="failure"
          color="warning"
          variant="subtle"
          title="Couldn't show the preview"
          :description="failure"
          data-testid="lesson-preview-error"
        />
        <UAlert
          v-if="problems.length > 0"
          color="error"
          variant="subtle"
          :title="`${problems.length} ${problems.length === 1 ? 'thing' : 'things'} to fix before this can be saved`"
          data-testid="document-problems"
        >
          <template #description>
            <ul class="mt-1 list-disc space-y-1 pl-5">
              <li
                v-for="(problem, index) in problems"
                :key="`${problem.code}-${problem.element}-${problem.detail ?? ''}-${index}`"
                data-testid="document-problem"
              >
                {{ documentProblemMessage(problem) }}
                <code
                  v-if="problem.detail"
                  class="text-xs"
                >{{ problem.detail }}</code>
              </li>
            </ul>
          </template>
        </UAlert>
        <p
          v-if="checking"
          class="text-sm text-muted"
        >
          Checking…
        </p>
        <LessonDocument
          v-else-if="tree"
          class="mx-auto max-w-160"
          :tree="tree"
          :embeds="false"
          author-view
        />
        <p
          v-else-if="!failure"
          class="text-sm text-muted"
        >
          Nothing to show yet. Write something first.
        </p>
      </div>
    </template>
  </UModal>
</template>
