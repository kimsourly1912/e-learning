<script setup lang="ts">
import type { JSONContent } from "@tiptap/core";
import { lessonImageFileSchema } from "#shared/courses";
import type { DocumentProblem } from "#shared/documents";
import { useRpc } from "~/utils/rpc";
import MarkdownEditor from "./MarkdownEditor.vue";
import { documentProblemMessage } from "./messages";
import { useAuthorErrors } from "./useAuthorErrors";

// The body of a document lesson (M17, decision 0051): the visual editor, with the Markdown box as the fallback. The
// visual editor opens a lesson only when its Markdown comes back byte for byte (`openDocument`); otherwise the lesson
// stays in the Markdown box with the reason, and nothing is changed or lost. TipTap and the Markdown parser are loaded
// here, on demand, with `import()`: no other page pays for them (test/unit/visual-editor/lazy-load.test.ts).
//
// `model` is the lesson's Markdown as last saved or typed in the box. The visual editor never writes to it while the
// author types; the page asks for the text at save time with `collect()`, which converts and checks the document.

const props = defineProps<{ lessonId: string }>();
const model = defineModel<string>({ required: true });
const { checkUpload, report } = useAuthorErrors();

type Mode = "loading" | "visual" | "markdown";
type CollectResult = { ok: true; markdown: string } | { ok: false };

const VisualEditor = defineAsyncComponent(() => import("~/features/documents/editor/VisualEditor.vue"));

const mode = ref<Mode>("loading");
/** Why the lesson is in the Markdown box, or why a switch to the visual editor was refused. */
const reasons = ref<string[]>([]);
const switchNote = ref<string | null>(null);
const content = shallowRef<JSONContent | null>(null);
const visual = useTemplateRef<{
  dirty: boolean;
  isDirty: () => boolean;
  clearProblems: () => void;
  toMarkdown: () => Promise<{ ok: true; markdown: string } | { ok: false; problems: string[] }>;
  showProblems: (problems: { message: string; element?: string }[]) => void;
  matches: (content: JSONContent) => boolean;
  replace: (content: JSONContent) => void;
  current: () => string;
  snapshotOf: (content: JSONContent) => string;
  setBaseline: (saved: string) => void;
}>("visual");
const markdown = useTemplateRef<InstanceType<typeof MarkdownEditor>>("markdown");

/** The visual editor's document as the last `collect()` handed it to a save, so `rebase` can tell later typing apart. */
let sent: string | null = null;

let core: Promise<typeof import("~/features/documents/editor")> | undefined;

/** Opens the lesson's Markdown in the visual editor's terms, or says why not. A failed load is a reason too. */
async function openText(text: string): Promise<{ ok: true; content: JSONContent } | { ok: false; problems: string[] }> {
  try {
    core ??= import("~/features/documents/editor");
    return await (await core).openDocument({ markdown: text });
  } catch {
    core = undefined;
    return { ok: false, problems: ["the visual editor couldn't load (check the connection and try again)"] };
  }
}

async function start() {
  const result = await openText(model.value);
  if (result.ok) {
    content.value = result.content;
    mode.value = "visual";
  } else {
    reasons.value = result.problems;
    mode.value = "markdown";
  }
}

async function toMarkdownBox() {
  switchNote.value = null;
  const editor = visual.value;
  if (editor?.isDirty()) {
    const result = await editor.toMarkdown();
    if (!result.ok) {
      switchNote.value = "Can't switch yet: fix the marked blocks first.";
      return;
    }
    model.value = result.markdown;
  }
  reasons.value = [];
  mode.value = "markdown";
}

async function toVisual() {
  const result = await openText(model.value);
  if (!result.ok) {
    reasons.value = result.problems;
    return;
  }
  content.value = result.content;
  reasons.value = [];
  mode.value = "visual";
}

async function uploadImage(file: File) {
  if (!checkUpload(lessonImageFileSchema, file)) return null;
  try {
    return (await useRpc().lesson.uploadImage({ id: props.lessonId, file })).src;
  } catch (error) {
    await report(error);
    return null;
  }
}

/** The Markdown to save. An editor with no changes gives back the saved text itself, so a save never rewrites a lesson. */
async function collect(): Promise<CollectResult> {
  if (mode.value !== "visual") return { ok: true, markdown: model.value };
  const editor = visual.value;
  if (!editor) return { ok: false };
  // Problems from an earlier attempt are about text the author may have changed since: each save starts clean.
  editor.clearProblems();
  sent = editor.current();
  if (!editor.isDirty()) return { ok: true, markdown: model.value };
  const result = await editor.toMarkdown();
  return result.ok ? { ok: true, markdown: result.markdown } : { ok: false };
}

/**
 * After a save: `text` is the server's Markdown (the page's v-model catches up a moment later, so it is passed in). The
 * editor's "saved" mark moves to it. The author may have kept typing while the save was on its way: that text stays and
 * counts as unsaved. The document is replaced only when the server's version reads differently from what was sent and
 * the author typed nothing since, so a save never throws away a word.
 */
async function rebase(text: string) {
  const handed = sent;
  sent = null;
  if (mode.value !== "visual" || !visual.value) return;
  const result = await openText(text);
  const editor = visual.value;
  if (!editor) return;
  if (!result.ok) {
    // The server's text can't open here. Keep the editor if the author typed since the save; else show the text.
    if (handed === null ? editor.isDirty() : editor.current() !== handed) return;
    reasons.value = result.problems;
    mode.value = "markdown";
    return;
  }
  const saved = editor.snapshotOf(result.content);
  if (handed !== null && saved !== handed && editor.current() === handed) editor.replace(result.content);
  else editor.setBaseline(saved);
}

/** The server refused a save (400 DOCUMENT_INVALID): the problems go on their blocks, or into the box's list. */
function showProblems(problems: DocumentProblem[]) {
  if (mode.value === "visual") {
    visual.value?.showProblems(
      problems.map((problem) => ({
        message: `${documentProblemMessage(problem)}${problem.detail ? ` (${problem.detail})` : ""}`,
        element: problem.element,
      })),
    );
  } else {
    markdown.value?.showProblems(problems);
  }
}

/**
 * Import .md: loads a lesson file's body, unsaved. The text becomes the model (what a save sends while the editor has no
 * edits of its own), and the visual editor shows it as its clean starting point. The server's problems go on their blocks
 * as for a refused save; a body that can't open visually (an unknown block, say) goes to the Markdown box, which lists them.
 */
async function importText(options: { text: string }) {
  const { text } = options;
  model.value = text;
  sent = null;
  if (mode.value !== "visual" || !visual.value) return;
  const result = await openText(text);
  if (!result.ok) {
    reasons.value = result.problems;
    mode.value = "markdown";
    return;
  }
  visual.value.replace(result.content);
  try {
    const preview = await useRpc().lesson.previewDocument({ id: props.lessonId, documentBody: text });
    if (preview.problems.length > 0) showProblems(preview.problems);
  } catch (error) {
    await report(error);
  }
}

defineExpose({
  collect,
  rebase,
  showProblems,
  importText,
  ready: computed(() => mode.value !== "loading"),
  visualDirty: computed(() => mode.value === "visual" && visual.value?.dirty === true),
});

onMounted(start);
</script>

<template>
  <div
    class="space-y-3"
    data-testid="lesson-body-editor"
  >
    <div
      v-if="mode !== 'loading'"
      class="flex justify-end"
    >
      <UButton
        color="neutral"
        variant="outline"
        size="sm"
        :icon="mode === 'visual' ? 'i-lucide-file-code' : 'i-lucide-pencil-line'"
        :label="mode === 'visual' ? 'Edit as Markdown' : 'Edit visually'"
        data-testid="editor-mode-toggle"
        @click="mode === 'visual' ? toMarkdownBox() : toVisual()"
      />
    </div>

    <!-- Read out at the next pause: the reasons and notes appear while the author is working, they are not an alert. -->
    <div
      aria-live="polite"
      class="space-y-3"
      data-testid="editor-mode-status"
    >
      <UAlert
        v-if="mode === 'markdown' && reasons.length > 0"
        color="info"
        variant="subtle"
        title="This lesson is open as Markdown"
        data-testid="visual-unavailable"
      >
        <template #description>
          <p>The visual editor can't open it without changing it, so it stays as text and nothing is lost.</p>
          <ul class="mt-1 list-disc space-y-1 pl-5">
            <li
              v-for="reason in reasons"
              :key="reason"
              data-testid="visual-unavailable-reason"
            >
              {{ reason }}
            </li>
          </ul>
        </template>
      </UAlert>
      <UAlert
        v-if="switchNote"
        color="warning"
        variant="subtle"
        :title="switchNote"
        data-testid="switch-note"
      />
    </div>

    <LoadingSkeleton
      v-if="mode === 'loading'"
      label="Opening the lesson"
      class="space-y-4"
      data-testid="lesson-body-loading"
    >
      <SkeletonPanel
        :fields="0"
        textarea
      />
    </LoadingSkeleton>
    <VisualEditor
      v-else-if="mode === 'visual' && content"
      ref="visual"
      :content="content"
      :upload-image="uploadImage"
    />
    <MarkdownEditor
      v-else-if="mode === 'markdown'"
      ref="markdown"
      v-model="model"
      :lesson-id="lessonId"
    />
  </div>
</template>
