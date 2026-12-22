<script setup lang="ts">
import type { JSONContent } from "@tiptap/core";
import type { DocumentProblem } from "#shared/documents";
import type { PhotoSearchInput } from "#shared/contracts/lesson";
import { rpcErrorCode, useRpc } from "~/utils/rpc";
import { useLessonPictures } from "~/features/authoring/composables/useLessonPictures";
import { documentProblemMessage } from "~/features/authoring/utils/messages";
import { LESSON_PICTURE } from "~/features/authoring/utils/shrink-image";
import LessonBodySkeleton from "./LessonBodySkeleton.vue";
import { useAuthorErrors } from "~/features/authoring/composables/useAuthorErrors";
import PictureEditor from "./PictureEditor.vue";

// The body of a document lesson: one visual editor (M17, decision 0051; decision 0053). Authors never see Markdown.
// Every lesson opens here (`openDocument`): a part the editor can't edit without changing it opens as a locked block,
// kept exactly. TipTap and the Markdown parser are loaded here, on demand, with `import()`: no other page pays for them
// (test/unit/visual-editor/lazy-load.test.ts). If they can't load, the author is told and can try again.
//
// `model` is the lesson's Markdown as last saved. The editor never writes to it while the author types; the page asks
// for the text at save time with `collect()`, which converts and checks the document.

const props = defineProps<{ lessonId: string; /** Put the cursor in the text when the editor opens. */ autofocus?: boolean }>();
const model = defineModel<string>({ required: true });
const { messageFor, report } = useAuthorErrors();
const { uploadImage, edit, editor: pictureEditor, done: pictureDone, cancel: pictureCancel, closed: pictureClosed } = useLessonPictures({ lessonId: () => props.lessonId });

type Mode = "loading" | "ready" | "failed";
type CollectResult = { ok: true; markdown: string } | { ok: false };

/** The editor component, once its code is here. Loaded by `start`, not by an async component, which would leave the
 * box empty meanwhile and say nothing when the code can't load. */
const VisualEditor = shallowRef<typeof import("~/features/documents/editor/VisualEditor.vue")["default"] | null>(null);

const mode = ref<Mode>("loading");
/** The editor has drawn the lesson: until then the placeholder covers it. */
const drawn = ref(false);
const content = shallowRef<JSONContent | null>(null);
/** How many parts of the lesson are locked (shown once, above the editor). */
const locked = ref(0);
const visual = useTemplateRef<{
  dirty: boolean;
  isDirty: () => boolean;
  clearProblems: () => void;
  toMarkdown: () => Promise<{ ok: true; markdown: string } | { ok: false; problems: string[] }>;
  showProblems: (problems: { message: string; element?: string }[]) => void;
  replace: (content: JSONContent) => void;
  current: () => string;
  snapshotOf: (content: JSONContent) => string;
  setBaseline: (saved: string) => void;
}>("visual");

/** The editor's document as the last `collect()` handed it to a save, so `rebase` can tell later typing apart. */
let sent: string | null = null;

let core: Promise<typeof import("~/features/documents/editor")> | undefined;

/** Opens the lesson's Markdown in the editor's terms, or null when the editor couldn't load. */
async function openText(text: string) {
  try {
    core ??= import("~/features/documents/editor");
    const result = await (await core).openDocument({ markdown: text });
    return result.ok ? result : null;
  } catch {
    core = undefined;
    return null;
  }
}

async function loadEditor() {
  try {
    return (await import("~/features/documents/editor/VisualEditor.vue")).default;
  } catch {
    return null;
  }
}

async function start() {
  mode.value = "loading";
  drawn.value = false;
  const [result, component] = await Promise.all([openText(model.value), loadEditor()]);
  if (!result || !component) {
    mode.value = "failed";
    return;
  }
  VisualEditor.value = component;
  content.value = result.content;
  locked.value = result.locked;
  mode.value = "ready";
}

/** Free photos for the image box; the reason goes back to the box, as for an upload. */
async function searchPhotos(input: PhotoSearchInput) {
  try {
    return { ok: true as const, ...(await useRpc().lesson.searchPhotos(input)) };
  } catch (error) {
    if (rpcErrorCode(error) === "UNAUTHENTICATED") await report(error);
    return { ok: false as const, message: messageFor(error) };
  }
}

/**
 * The editor's text now, checked and turned into Markdown (the preview reads it here). An editor with no changes gives
 * back the saved text itself, so a save never rewrites a lesson.
 */
async function read(): Promise<CollectResult> {
  const editor = visual.value;
  if (mode.value !== "ready" || !editor) return { ok: false };
  // Problems from an earlier attempt are about text the author may have changed since: each read starts clean.
  editor.clearProblems();
  if (!editor.isDirty()) return { ok: true, markdown: model.value };
  const result = await editor.toMarkdown();
  return result.ok ? { ok: true, markdown: result.markdown } : { ok: false };
}

/** The Markdown to save. Only a save may call this: it remembers what was handed over, for `rebase`. */
async function collect(): Promise<CollectResult> {
  if (mode.value === "ready" && visual.value) sent = visual.value.current();
  return read();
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
  if (mode.value !== "ready" || !visual.value) return;
  const result = await openText(text);
  const editor = visual.value;
  if (!editor || !result) return;
  const saved = editor.snapshotOf(result.content);
  if (handed !== null && saved !== handed && editor.current() === handed) {
    editor.replace(result.content);
    locked.value = result.locked;
  } else {
    editor.setBaseline(saved);
  }
}

/** The server refused a save (400 DOCUMENT_INVALID): the problems go on their blocks, or into the editor's list. */
function showProblems(problems: DocumentProblem[]) {
  visual.value?.showProblems(
    problems.map((problem) => ({
      message: `${documentProblemMessage(problem)}${problem.detail ? ` (${problem.detail})` : ""}`,
      element: problem.element,
    })),
  );
}

/**
 * Import .md (M18): loads a lesson file's body, unsaved. The text becomes the model (what a save sends while the editor
 * has no edits of its own), and the editor shows it as its clean starting point, a part it can't hold locked as on open.
 * The server's problems go on their blocks as for a refused save.
 */
async function importText(options: { text: string }) {
  const { text } = options;
  model.value = text;
  sent = null;
  if (mode.value !== "ready" || !visual.value) return;
  const result = await openText(text);
  if (!result || !visual.value) return;
  visual.value.replace(result.content);
  locked.value = result.locked;
  try {
    const preview = await useRpc().lesson.previewDocument({ id: props.lessonId, documentBody: text });
    if (preview.problems.length > 0) showProblems(preview.problems);
  } catch (error) {
    await report(error);
  }
}

defineExpose({
  read,
  collect,
  rebase,
  showProblems,
  importText,
  ready: computed(() => mode.value === "ready"),
  visualDirty: computed(() => mode.value === "ready" && visual.value?.dirty === true),
});

onMounted(start);
</script>

<template>
  <div data-testid="lesson-body-editor">
    <!-- Read out at the next pause: the note appears while the author is working, it is not an alert. -->
    <div
      aria-live="polite"
      data-testid="editor-status"
    >
      <UAlert
        v-if="mode === 'ready' && locked > 0"
        class="mb-3"
        color="info"
        variant="subtle"
        :title="locked === 1 ? 'One part of this lesson can\'t be edited here' : `${locked} parts of this lesson can't be edited here`"
        description="They are marked with a lock and kept exactly as they were written. You can move or delete them."
        data-testid="locked-note"
      />
    </div>

    <UAlert
      v-if="mode === 'failed'"
      color="warning"
      variant="subtle"
      title="The editor couldn't load"
      description="Check the connection and try again. Nothing was changed."
      :actions="[{ label: 'Try again', color: 'neutral', variant: 'outline', onClick: start }]"
      data-testid="editor-failed"
    />
    <!-- The placeholder and the editor share one grid cell. The editor draws itself underneath, unseen, and the
         placeholder then fades out over the finished text: the box never empties and never moves. -->
    <div
      v-else
      class="grid"
    >
      <component
        :is="VisualEditor"
        v-if="mode === 'ready' && VisualEditor && content"
        ref="visual"
        class="col-start-1 row-start-1 min-w-0"
        :class="drawn ? undefined : 'opacity-0'"
        :content="content"
        :upload-image="uploadImage"
        :edit-picture="edit"
        :search-photos="searchPhotos"
        :autofocus="autofocus"
        @drawn="drawn = true"
      />
      <Transition
        leave-active-class="transition-opacity duration-200 ease-out motion-reduce:transition-none"
        leave-to-class="opacity-0"
      >
        <LoadingSkeleton
          v-if="!drawn"
          label="Opening the lesson"
          class="pointer-events-none z-10 col-start-1 row-start-1 grid min-w-0"
          data-testid="lesson-body-loading"
        >
          <LessonBodySkeleton />
        </LoadingSkeleton>
      </Transition>
    </div>
    <PictureEditor
      :open="pictureEditor.open"
      :file="pictureEditor.file"
      :max-width="LESSON_PICTURE.maxWidth"
      :max-height="LESSON_PICTURE.maxHeight"
      :max-bytes="LESSON_PICTURE.maxBytes"
      :exact="LESSON_PICTURE.exact"
      :save-label="pictureEditor.saveLabel"
      @done="pictureDone"
      @cancel="pictureCancel"
      @closed="pictureClosed"
    />
  </div>
</template>
