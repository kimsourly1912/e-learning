<script setup lang="ts">
import type { DropdownMenuItem } from "@nuxt/ui";
import { IMAGE_MIME_TYPES, lessonImageFileSchema } from "#shared/courses";
import { DOCUMENT_SNIPPETS } from "#shared/document-snippets";
import type { DocumentSnippetId } from "#shared/document-snippets";
import { IMAGE_ALT_PLACEHOLDER } from "#shared/documents";
import type { DocumentProblem, DocumentTree } from "#shared/documents";
import { LessonDocument } from "~/features/documents";
import { useRpc } from "~/utils/rpc";
import FilePickButton from "./FilePickButton.vue";
import { insertSnippet } from "./markdown-insert";
import { documentProblemMessage } from "./messages";
import { useAuthorErrors } from "./useAuthorErrors";

// The document editor (M15, decision 0046): the lesson's Markdown as plain text, with a Preview tab that shows what the
// server will keep and an Insert menu for the components. The server checks the text exactly as a save does
// (lesson.previewDocument, a moment after the author stops typing) and lists every problem; a save with a problem is
// refused, so the list is shown under the text too. Nothing here decides what is allowed.

const props = defineProps<{ lessonId: string }>();
const model = defineModel<string>({ required: true });
const { checkUpload, messageFor, report } = useAuthorErrors();

const PREVIEW_DELAY_MS = 600;
const tab = ref<"write" | "preview">("write");
const tabs = [
  { label: "Write", value: "write" },
  { label: "Preview", value: "preview" },
];
// Shallow: the tree is read-only data, often large, and Vue's deep unwrapping would also mangle its recursive type.
const tree = shallowRef<DocumentTree | null>(null);
const problems = ref<DocumentProblem[]>([]);
const checking = ref(false);
const checkError = ref<string | null>(null);
/** The list came from a refused save: the one case the problems interrupt a screen reader (role="alert"). */
const refused = ref(false);
const uploading = ref(false);
const box = useTemplateRef<HTMLElement>("box");

let timer: ReturnType<typeof setTimeout> | undefined;
/** Each check gets a number, and only the newest answer is used (an older one can arrive later). */
let latest = 0;

async function check() {
  clearTimeout(timer);
  const run = ++latest;
  const text = model.value;
  if (text.trim() === "") {
    tree.value = null;
    problems.value = [];
    checkError.value = null;
    checking.value = false;
    return;
  }
  checking.value = true;
  try {
    const result = await useRpc().lesson.previewDocument({ id: props.lessonId, documentBody: text });
    if (run !== latest) return;
    tree.value = result.tree;
    problems.value = result.problems;
    checkError.value = null;
    refused.value = false;
  } catch (error) {
    if (run !== latest) return;
    checkError.value = messageFor(error);
  } finally {
    if (run === latest) checking.value = false;
  }
}

function checkSoon() {
  clearTimeout(timer);
  timer = setTimeout(check, PREVIEW_DELAY_MS);
}

watch(model, checkSoon);
watch(tab, (value) => {
  if (value === "preview") void check();
});
onMounted(check);
onBeforeUnmount(() => clearTimeout(timer));

/** After a refused save: show the server's own list at once, without waiting for the next check. */
function showProblems(list: DocumentProblem[]) {
  problems.value = list;
  refused.value = true;
}
defineExpose({ showProblems });

function textarea() {
  return box.value?.querySelector("textarea") ?? null;
}

async function insert(snippet: string, select?: string) {
  const element = textarea();
  const start = element?.selectionStart ?? model.value.length;
  const end = element?.selectionEnd ?? model.value.length;
  const result = insertSnippet({ text: model.value, start, end, snippet, select });
  model.value = result.text;
  tab.value = "write";
  await nextTick();
  const field = textarea();
  field?.focus();
  field?.setSelectionRange(result.selectionStart, result.selectionEnd);
}

const SNIPPET_ITEMS: { id: DocumentSnippetId; label: string; icon: string }[] = [
  { id: "note", label: "Note", icon: "i-lucide-info" },
  { id: "tip", label: "Tip", icon: "i-lucide-lightbulb" },
  { id: "warning", label: "Warning", icon: "i-lucide-triangle-alert" },
  { id: "tabs", label: "Tabs", icon: "i-lucide-panels-top-left" },
  { id: "code-group", label: "Code group", icon: "i-lucide-square-code" },
  { id: "steps", label: "Steps", icon: "i-lucide-list-ordered" },
  { id: "prompt", label: "Prompt", icon: "i-lucide-terminal" },
  { id: "collapsible", label: "Collapsible", icon: "i-lucide-chevrons-up-down" },
  { id: "video", label: "Video", icon: "i-lucide-circle-play" },
  { id: "diagram", label: "Diagram", icon: "i-lucide-git-fork" },
  { id: "table", label: "Table", icon: "i-lucide-table" },
];
const items: DropdownMenuItem[] = SNIPPET_ITEMS.map(({ id, label, icon }) => ({
  label,
  icon,
  onSelect: () => insert(DOCUMENT_SNIPPETS[id]),
}));


async function insertImage(file: File) {
  if (!checkUpload(lessonImageFileSchema, file)) return;
  uploading.value = true;
  try {
    const { src } = await useRpc().lesson.uploadImage({ id: props.lessonId, file });
    await insert(`![${IMAGE_ALT_PLACEHOLDER}](${src})\n`, IMAGE_ALT_PLACEHOLDER);
  } catch (error) {
    await report(error);
  } finally {
    uploading.value = false;
  }
}
</script>

<template>
  <div
    class="space-y-3"
    data-testid="markdown-editor"
  >
    <div class="flex flex-wrap items-center justify-between gap-2">
      <UTabs
        v-model="tab"
        :items="tabs"
        :content="false"
        size="sm"
        class="w-auto"
      />
      <div class="flex flex-wrap items-center gap-2">
        <UDropdownMenu :items="items">
          <UButton
            color="neutral"
            variant="outline"
            size="sm"
            icon="i-lucide-plus"
            trailing-icon="i-lucide-chevron-down"
            label="Insert"
            data-testid="insert-menu"
          />
        </UDropdownMenu>
        <FilePickButton
          label="Image"
          icon="i-lucide-image"
          :accept="IMAGE_MIME_TYPES.join(',')"
          :loading="uploading"
          @pick="insertImage"
        />
      </div>
    </div>

    <div
      v-show="tab === 'write'"
      ref="box"
    >
      <UTextarea
        v-model="model"
        autoresize
        :rows="16"
        :maxrows="40"
        placeholder="Write the lesson in Markdown…"
        aria-label="Lesson text in Markdown"
        class="w-full"
        :ui="{ base: 'font-mono text-sm' }"
        data-testid="markdown-text"
      />
    </div>

    <div
      v-if="tab === 'preview'"
      class="min-h-40 border border-default bg-default p-5"
      data-testid="markdown-preview"
    >
      <LessonDocument
        v-if="tree"
        :tree="tree"
        :embeds="false"
        author-view
      />
      <p
        v-else
        class="text-sm text-muted"
      >
        {{ checking ? "Checking…" : "Nothing to show yet. Write something first." }}
      </p>
    </div>

    <!-- The checks run while the author types, so their results are a polite live region: read out at the next pause,
         never cutting in. Only a refused save is an alert. The region is always on the page, so changes are announced. -->
    <div
      aria-live="polite"
      class="space-y-3"
      data-testid="document-check-status"
    >
      <UAlert
        v-if="checkError"
        color="warning"
        variant="subtle"
        title="Couldn't check the text"
        :description="checkError"
        data-testid="document-check-error"
      />
      <UAlert
        v-if="problems.length > 0"
        color="error"
        variant="subtle"
        :title="`${problems.length} ${problems.length === 1 ? 'thing' : 'things'} to fix before this can be saved`"
        :role="refused ? 'alert' : undefined"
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
              <span class="text-xs text-muted"> {{ problem.code }} · {{ problem.element }}</span>
            </li>
          </ul>
        </template>
      </UAlert>
    </div>
  </div>
</template>
