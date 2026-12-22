<script setup lang="ts">
import { createReusableTemplate, useMediaQuery } from "@vueuse/core";
import { useAuthorDraft } from "~/utils/author-leave";
import type { FormErrorEvent, FormSubmitEvent } from "@nuxt/ui";
import type { LessonView } from "#shared/contracts/lesson";
import type { LessonFrontMatter } from "#shared/documents/lesson-file";
import { lessonPdfFileSchema, parseVideoLink } from "#shared/courses";
import { LESSON_DESCRIPTION_MAX } from "#shared/documents";
import type { DocumentProblem } from "#shared/documents";
import { useAuthorErrors } from "~/features/authoring/composables/useAuthorErrors";
import { useCourseUpdateGate } from "~/features/authoring/composables/useCourseUpdateGate";
import { lessonEditFormSchema } from "~/features/authoring/schemas/form-schemas";
import type { LessonEditFormData } from "~/features/authoring/schemas/form-schemas";
import { lessonAddress } from "~/features/authoring/utils/address";
import { importVersion, importedFields } from "~/features/authoring/utils/lesson-import";
import { readLessonLink } from "~/features/authoring/utils/lesson-link";
import { LESSON_TYPE_ICONS } from "~/features/authoring/utils/lesson-types";
import { authoringErrorMessage } from "~/features/authoring/utils/messages";
import { missingImageNumbers, missingImageSrcs } from "~/features/authoring/utils/missing-images";
import { rpcErrorCode, useRpc } from "~/utils/rpc";
import AuthorAddress from "./AuthorAddress.vue";
import DurationInput from "./DurationInput.vue";
import FilePickButton from "./FilePickButton.vue";
import LessonBodyEditor from "./LessonBodyEditor.vue";
import LessonFileTools from "./LessonFileTools.vue";
import LessonPageSkeleton from "./LessonPageSkeleton.vue";
import LessonPreview from "./LessonPreview.vue";
import LessonQuizEditor from "./LessonQuizEditor.vue";
import LessonReadOnlyView from "./LessonReadOnlyView.vue";

// One lesson in the author area. The form remembers the lesson version it was filled from. A save from an older
// tab gets 409: the page keeps the author's title, length, video and document text as typed, and replaces them with
// the latest version only when the author chooses to, so a long document is never thrown away. A document is stored as
// Markdown. The author edits it in the visual editor (M17) or, when a lesson can't open there without being changed, in
// the Markdown box; a save with anything not allowed is refused, with each problem shown on its block or in the list.
//
// Layout (writing first, its own `lesson-editor` layout with no site navigation): the page's header stays at the top
// with the back link, the lesson's name, the save state and Save (also Ctrl/Cmd+S). Under it is the text. The lesson's
// fields (title, address, description, time, PDF) and its file (export, import) are in the settings panel: a column on the right on a wide screen, which
// the author can hide, and a dialog opened from the header on a narrow one.

const route = useRoute();
const courseId = String(route.params.id);
const lessonId = String(route.params.lessonId);
const { checkUpload, report, messageFor } = useAuthorErrors();
const toast = useToast();

const lesson = ref<LessonView | null>(null);
/** What the link here said about the lesson, for the placeholder's shape only. */
const linkHint = readLessonLink(useRouter().options.history.state);
const blocked = ref<string | null>(null);
const saving = ref(false);
const uploading = ref(false);
const form = reactive({ title: "", durationSeconds: 0, videoLink: "", description: "" });
/** The lesson's Markdown: as last saved, or as typed in the Markdown box. The visual editor holds its own document. */
const documentBody = ref("");
/** The Markdown the server has (what a save without changes would send). */
const savedBody = ref("");
const savedForm = ref("");
/** The fields next to the text (title, length, slug, description...), as filled and as typed. */
const savedFields = ref("");
const currentFields = computed(() => JSON.stringify(form));
const currentForm = computed(() => JSON.stringify({ ...form, documentBody: documentBody.value }));
const editor = useTemplateRef<InstanceType<typeof LessonBodyEditor>>("editor");
const previewOpen = ref(false);

/** The text the preview shows: the editor's current, unsaved Markdown (null when the editor refused a part). */
async function previewText() {
  if (!editor.value) return documentBody.value;
  const collected = await editor.value.collect();
  return collected.ok ? collected.markdown : null;
}
const formRef = useTemplateRef<{ submit: () => Promise<void> }>("lessonForm");
const unsaved = computed(() => !!savedForm.value && (currentForm.value !== savedForm.value || editor.value?.visualDirty === true));
useAuthorDraft(() => unsaved.value);
/** At `lg` and up the settings are a column next to the text; below it, a dialog. */
const wide = useMediaQuery("(min-width: 1024px)");
const panelOpen = ref(true);
const dialogOpen = ref(false);
const settingsShown = computed(() => (wide.value ? panelOpen.value : dialogOpen.value));
const [DefineFields, LessonFields] = createReusableTemplate();
const [DefineFiles, LessonFiles] = createReusableTemplate();
const SETTINGS_FIELDS = new Set(["title", "description", "durationSeconds"]);

function toggleSettings() {
  if (wide.value) panelOpen.value = !panelOpen.value;
  else dialogOpen.value = !dialogOpen.value;
}

function showSettings() {
  if (wide.value) panelOpen.value = true;
  else dialogOpen.value = true;
}
/** Changes with each fresh start of the editor (loading the latest version), which opens it again from the saved text. */
const editorKey = ref(0);
const formVersion = ref(0);
/** The version the form was filled from. A file with no version of its own is saved against this one. */
const filledVersion = ref(0);
/** True after a 409 while the form still holds edits made on an older version. */
const conflict = ref(false);
/** The form holds a loaded file (Import .md), so a 409 is worded for it. Cleared when the page is filled again. */
const fromFile = ref(false);
/** Addresses from a 409 IMAGE_MISSING: the save added images the daily cleanup removed. The edits stay as typed. */
const missingSrcs = ref<string[]>([]);
/** Where those images sit in the document now; empty once the author has deleted them all. */
const missingNumbers = computed(() => missingImageNumbers({ markdown: documentBody.value, srcs: missingSrcs.value }));

const schema = computed(() => lessonEditFormSchema(lesson.value?.type ?? "document"));
const VIDEO_LINKS = { youtube: "https://www.youtube.com/watch?v=", vimeo: "https://vimeo.com/", stream: "" } as const;

function fill(view: LessonView) {
  lesson.value = view;
  form.title = view.title;
  form.durationSeconds = view.durationSeconds;
  form.videoLink = view.video ? `${VIDEO_LINKS[view.video.source]}${view.video.ref}` : "";
  form.description = view.description;
  documentBody.value = view.documentBody ?? "";
  savedBody.value = documentBody.value;
  savedFields.value = currentFields.value;
  formVersion.value = view.version;
  filledVersion.value = view.version;
  fromFile.value = false;
  savedForm.value = currentForm.value;
}

/**
 * The course's status decides what the Address says (unknown until it is read: no Address shows) and whether the lesson
 * can be edited: a course that has left draft is edited through its update (M23), so without one this page shows a
 * way back to the course instead of an editor whose every save would be refused.
 */
const gate = useCourseUpdateGate(courseId);
const coursePublished = computed(() => (gate.status.value === null ? null : gate.status.value === "published"));
const address = computed(() =>
  lesson.value && coursePublished.value !== null
    ? lessonAddress({ courseId, published: coursePublished.value, lesson: lesson.value })
    : null,
);

/** The published lesson, shown read-only while the course has no update. */
const liveLesson = ref<LessonView | null>(null);

async function load() {
  // Both at once: the lesson is read the same way whether or not it can be edited. It is shown only when both are
  // known, so the page is drawn in one step.
  const [, read] = await Promise.allSettled([gate.load(), useRpc().lesson.get({ id: lessonId })]);
  if (gate.needsUpdate.value) {
    // No update yet: the lesson is shown as learners see it, read-only (the server allows reading it). If it can't be
    // read, the notice above still says how to get to an editor, which is not worth an error here.
    if (read.status === "fulfilled") liveLesson.value = read.value;
    return;
  }
  if (read.status === "fulfilled") {
    fill(read.value);
  } else {
    const error: unknown = read.reason;
    const code = rpcErrorCode(error);
    if (code === "FORBIDDEN" || code === "LESSON_NOT_FOUND") blocked.value = messageFor(error);
    else await report(error);
  }
}

/** After a 409: refresh the lesson (PDF, version) but keep what the author typed in the form and editor. */
async function showLatestAfterConflict() {
  try {
    lesson.value = await useRpc().lesson.get({ id: lessonId });
    conflict.value = true;
  } catch (error) {
    await report(error);
  }
}

/** The author chose to drop their edits and continue from the latest version. */
function loadLatest() {
  if (lesson.value) fill(lesson.value);
  editorKey.value += 1;
  conflict.value = false;
}

async function save(event: FormSubmitEvent<LessonEditFormData>) {
  if (!lesson.value) return;
  const { title, durationSeconds, videoLink, description } = event.data;
  const video = lesson.value.type === "video" ? parseVideoLink(videoLink) : null;
  if (lesson.value.type === "video" && !video) return;
  saving.value = true;
  missingSrcs.value = [];
  try {
    // A document's text comes from the visual editor, converted and checked here (a refusal is shown on its block), or
    // from the Markdown box as typed. Nothing changed anywhere: nothing is sent.
    let body = documentBody.value;
    if (lesson.value.type === "document" && editor.value) {
      const collected = await editor.value.collect();
      if (!collected.ok) return;
      body = collected.markdown;
    }
    if (lesson.value.type === "document" && currentFields.value === savedFields.value && body === savedBody.value) {
      toast.add({ title: "No changes to save" });
      return;
    }
    const view = await useRpc().lesson.update({
      id: lessonId,
      expectedVersion: formVersion.value,
      title,
      durationSeconds,
      ...(video ? { video } : {}),
      ...(lesson.value.type === "document" ? { description, documentBody: body } : {}),
    });
    fill(view);
    await editor.value?.rebase(view.documentBody ?? "");
    conflict.value = false;
    toast.add({ title: "Lesson saved" });
  } catch (error) {
    // IMAGE_MISSING shows in the notice above the editor, so no toast repeats it; with no addresses, it falls back to
    // the toast.
    const srcs = missingImageSrcs(error);
    if (srcs.length > 0) {
      missingSrcs.value = srcs;
      return;
    }
    const code = await report(error);
    if (code === "VERSION_CONFLICT") await showLatestAfterConflict();
    if (code === "DOCUMENT_INVALID") editor.value?.showProblems(refusedProblems(error));
  } finally {
    saving.value = false;
  }
}

/** A field the form refused may sit in the hidden settings panel: show the panel so its message is seen. */
function onInvalid(event: FormErrorEvent) {
  if (event.errors.some((error) => error.name && SETTINGS_FIELDS.has(error.name))) showSettings();
}

// Ctrl+S (Cmd+S on a Mac) saves from anywhere on the page, the text and the fields included, instead of the browser's
// "save page". The form checks and sends exactly as the Save button does.
defineShortcuts({
  meta_s: {
    usingInput: true,
    handler: () => {
      if (lesson.value && !saving.value) void formRef.value?.submit();
    },
  },
});

/** What Import .md compares a file with: the form as it is now, and the length the lesson has saved. */
const importCurrent = computed(() => ({
  title: form.title,
  description: form.description,
  durationSeconds: form.durationSeconds,
  savedDurationSeconds: lesson.value?.durationSeconds ?? form.durationSeconds,
  body: documentBody.value,
}));
const hasUnsavedChanges = computed(() => currentForm.value !== savedForm.value || editor.value?.visualDirty === true);

/**
 * Import .md, after the author confirmed the review: the file's values fill the form and its body goes into the editor,
 * all unsaved. A field the file leaves out keeps its value. Save sends the lower of the file's version and the page's
 * (importVersion), so a file from an older version, or one newer than the page, gets the 409.
 */
async function loadLessonFile(file: { frontMatter: LessonFrontMatter; body: string; replaceAnyway: boolean }) {
  const { frontMatter, body, replaceAnyway } = file;
  // A save on its way would fill the form from the server when it returns, over the file's title and fields.
  if (saving.value) return;
  Object.assign(form, importedFields({ frontMatter, body, current: importCurrent.value }));
  formVersion.value = importVersion({ fileVersion: frontMatter.version, loadedVersion: filledVersion.value, replaceAnyway });
  fromFile.value = true;
  missingSrcs.value = [];
  await editor.value?.importText({ text: body });
  toast.add({ title: "File loaded. Nothing is saved until you press Save." });
}

/** The problems a refused save lists (400 DOCUMENT_INVALID, `data.problems`). */
function refusedProblems(error: unknown) {
  const problems = (error as { data?: { problems?: unknown } }).data?.problems;
  return Array.isArray(problems) ? (problems as DocumentProblem[]) : [];
}

/**
 * A question reorder is guarded by the lesson version (it covers the question order). If this tab's form held that
 * version, the new one came from this tab, so the form adopts it and a title save doesn't get a false 409.
 */
// An arrow: the quiz editor emits these two as separate arguments.
const applyQuestionOrderBump = (previous: number, next: number) => {
  if (formVersion.value === previous) formVersion.value = next;
  if (lesson.value?.version === previous) lesson.value = { ...lesson.value, version: next };
};

/** A PDF change is guarded by the version this tab holds, so the form may adopt the new version. */
function applyPdfChange(view: LessonView) {
  const ownBump = lesson.value !== null && formVersion.value === lesson.value.version;
  lesson.value = view;
  if (ownBump) formVersion.value = view.version;
}

async function uploadPdf(file: File) {
  if (!lesson.value || !checkUpload({ schema: lessonPdfFileSchema, file })) return;
  uploading.value = true;
  try {
    applyPdfChange(await useRpc().lesson.uploadPdf({ id: lessonId, expectedVersion: lesson.value.version, file }));
  } catch (error) {
    const code = await report(error);
    if (code === "VERSION_CONFLICT") await showLatestAfterConflict();
  } finally {
    uploading.value = false;
  }
}

async function removePdf() {
  if (!lesson.value) return;
  uploading.value = true;
  try {
    applyPdfChange(await useRpc().lesson.removePdf({ id: lessonId, expectedVersion: lesson.value.version }));
  } catch (error) {
    const code = await report(error);
    if (code === "VERSION_CONFLICT") await showLatestAfterConflict();
  } finally {
    uploading.value = false;
  }
}

onMounted(load);
</script>

<template>
  <UForm
    ref="lessonForm"
    :schema="schema"
    :state="form"
    @submit="save"
    @error="onInvalid"
  >
    <!-- The lesson's fields, drawn once here and shown where they fit: the settings column (wide screen), the settings
         dialog (narrow) or, for a video or a quiz, the main column. -->
    <DefineFields>
      <div
        v-if="lesson"
        class="space-y-4"
      >
        <UFormField
          label="Title"
          name="title"
        >
          <UInput
            v-model="form.title"
            maxlength="120"
            class="w-full"
            data-testid="lesson-title"
          />
        </UFormField>
        <template v-if="lesson.type === 'document'">
          <UFormField
            label="Description (optional)"
            name="description"
            :help="`${form.description.length} / ${LESSON_DESCRIPTION_MAX} · Shown in search results`"
          >
            <AutoTextarea
              v-model="form.description"
              :rows="2"
              :maxlength="LESSON_DESCRIPTION_MAX"
              class="w-full"
              data-testid="lesson-description"
            />
          </UFormField>
        </template>
        <UFormField
          v-if="lesson.type === 'video'"
          label="YouTube or Vimeo link"
          name="videoLink"
          help="Swapping the video keeps every learner's progress."
        >
          <UInput
            v-model="form.videoLink"
            icon="i-lucide-link"
            class="w-full"
          />
        </UFormField>
        <DurationInput
          v-model="form.durationSeconds"
          :legend="lesson.type === 'video' ? 'Video length' : 'Estimated time'"
          :compact="lesson.type === 'document'"
        />
        <p
          v-if="lesson.type === 'quiz'"
          class="text-sm text-muted"
        >
          Questions save on their own, below.
        </p>
        <AuthorAddress
          v-if="address"
          :address="address"
          label="Lesson address"
          inline
        />
      </div>
    </DefineFields>

    <DefineFiles>
      <div
        v-if="lesson"
        class="space-y-3"
      >
        <h2 class="text-base font-semibold">
          Files
        </h2>
        <div>
          <div class="flex items-center justify-between gap-2">
            <h3 class="text-sm font-medium">
              PDF for learners (optional)
            </h3>
            <a
              v-if="lesson.pdfUrl"
              :href="lesson.pdfUrl"
              class="text-sm underline"
              aria-label="Download the attached PDF"
            >
              Download
            </a>
          </div>
          <p class="text-xs text-muted">
            At most 10 MB. Only signed-in learners get it.
          </p>
          <div class="mt-2 flex flex-wrap items-center gap-2">
            <FilePickButton
              :label="lesson.pdfUrl ? 'Replace PDF' : 'Attach PDF'"
              accept="application/pdf"
              :loading="uploading"
              @pick="uploadPdf"
            />
            <UButton
              v-if="lesson.pdfUrl"
              size="sm"
              variant="ghost"
              color="error"
              :disabled="uploading"
              @click="removePdf"
            >
              Remove PDF
            </UButton>
          </div>
        </div>
        <LessonFileTools
          :lesson-id="lessonId"
          :current="importCurrent"
          :loaded-version="filledVersion"
          :unsaved="hasUnsavedChanges"
          :disabled="!editor?.ready || saving"
          @load="loadLessonFile"
        />
      </div>
    </DefineFiles>

    <!-- The page's header (this layout has no site header): it stays at the top, so Save is always in reach. -->
    <header class="sticky top-0 z-40 border-b border-default bg-default">
      <UContainer class="flex h-14 items-center gap-2">
        <UButton
          :to="`/author/courses/${courseId}`"
          color="neutral"
          variant="ghost"
          icon="i-lucide-arrow-left"
          aria-label="Back to the course"
          data-testid="lesson-back"
        />
        <!-- Hidden on a phone, where only a few letters would fit; the title is in the settings. -->
        <h1 class="sr-only min-w-0 truncate text-sm font-semibold text-highlighted sm:not-sr-only">
          {{ lesson ? form.title || "Untitled lesson" : "Edit lesson" }}
        </h1>
        <UBadge
          v-if="lesson"
          variant="outline"
          color="neutral"
          :icon="LESSON_TYPE_ICONS[lesson.type]"
          class="hidden shrink-0 sm:inline-flex"
        >
          {{ lesson.type }}
        </UBadge>
        <div class="ml-auto flex shrink-0 items-center gap-2">
          <span
            v-if="lesson"
            class="hidden text-xs text-muted sm:inline"
            aria-live="polite"
            data-testid="save-state"
          >{{ unsaved ? "Unsaved changes" : "All changes saved" }}</span>
          <!-- The icon buttons touch: their own padding is the space between the icons. -->
          <div class="flex items-center">
            <UColorModeButton />
            <UButton
              v-if="lesson?.type === 'document'"
              type="button"
              color="neutral"
              variant="ghost"
              icon="i-lucide-eye"
              aria-label="Preview as learner"
              data-testid="preview-toggle"
              @click="previewOpen = true"
            />
            <UButton
              v-if="lesson?.type === 'document'"
              type="button"
              color="neutral"
              variant="ghost"
              icon="i-lucide-settings-2"
              :aria-label="wide && panelOpen ? 'Hide lesson settings' : 'Show lesson settings'"
              :aria-expanded="settingsShown"
              data-testid="settings-toggle"
              @click="toggleSettings"
            />
          </div>
          <UTooltip
            v-if="lesson"
            text="Save"
            :kbds="['meta', 's']"
          >
            <UButton
              type="submit"
              size="sm"
              icon="i-lucide-save"
              label="Save"
              aria-label="Save lesson"
              :loading="saving"
            />
          </UTooltip>
        </div>
      </UContainer>
    </header>

    <UContainer
      as="main"
      class="pb-16 pt-6"
    >
      <LessonPageSkeleton
        v-if="!lesson && !blocked && !gate.needsUpdate.value"
        :hint="linkHint"
        :settings="wide && panelOpen"
        data-testid="lesson-editor-loading"
      />

      <!-- Documents use the full width for the text and its settings column; the other types keep a narrow column. -->
      <div
        v-else-if="!lesson"
        class="mx-auto max-w-4xl"
      >
        <UAlert
          v-if="blocked"
          color="warning"
          variant="subtle"
          :title="blocked"
        />
        <template v-else-if="gate.needsUpdate.value">
          <UAlert
            color="neutral"
            variant="subtle"
            icon="i-lucide-lock"
            :title="`This course is ${gate.status.value}, so its lessons can't be edited directly`"
            description="Start an update on the course page, then open the lesson from there. Below is the lesson as learners see it now."
            orientation="horizontal"
            :ui="{ icon: 'self-start' }"
            class="mb-6"
            data-testid="lesson-needs-update"
          >
            <template #actions>
              <UButton
                :to="`/author/courses/${courseId}`"
                icon="i-lucide-arrow-left"
                label="Back to the course"
              />
            </template>
          </UAlert>
          <LessonReadOnlyView
            v-if="liveLesson"
            :lesson="liveLesson"
          />
        </template>
      </div>

      <div
        v-else
        :class="lesson.type === 'document' ? undefined : 'mx-auto max-w-4xl'"
      >
        <div
          class="grid gap-6"
          :class="lesson.type === 'document' && wide && panelOpen ? 'lg:grid-cols-[minmax(0,1fr)_20rem]' : undefined"
        >
          <div class="min-w-0 space-y-4">
            <div
              v-if="conflict"
              class="space-y-2"
              data-testid="version-conflict"
            >
              <UAlert
                color="warning"
                variant="subtle"
                :title="fromFile ? 'The lesson changed after you opened this page' : 'This lesson changed in another tab or window'"
                :description="fromFile
                  ? 'The file you loaded is still below, but it can\'t be saved over the newer lesson. Copy anything you want to keep, then load the latest version and import the file again.'
                  : 'Your unsaved changes are still below, but they can\'t be saved over the newer version. Copy anything you want to keep, then load the latest version.'"
              />
              <UButton
                type="button"
                color="warning"
                variant="outline"
                label="Load the latest version"
                @click="loadLatest"
              />
            </div>

            <template v-if="lesson.type === 'document'">
              <UAlert
                v-if="missingNumbers.length > 0"
                color="error"
                variant="subtle"
                :title="authoringErrorMessage('IMAGE_MISSING')"
                :description="`Not saved yet. Missing: ${missingNumbers.map((n) => `image ${n}`).join(', ')}, counting from the top. Your edits are still here.`"
                role="alert"
                data-testid="missing-images"
              />
              <LessonBodyEditor
                :key="editorKey"
                ref="editor"
                v-model="documentBody"
                :lesson-id="lessonId"
                autofocus
              />
            </template>

            <section
              v-else
              class="space-y-4 border border-default bg-default p-5"
            >
              <h2 class="text-base font-semibold">
                Details
              </h2>
              <LessonFields />
            </section>
          </div>

          <!-- Kept short enough to fit a laptop screen whole. In a lower window it scrolls on its own, or its end would be
               out of reach beside a long text.
               The negative margin reaches into the page's bottom padding, so it stays put to the very end of the page. -->
          <aside
            v-if="lesson.type === 'document' && wide && panelOpen"
            id="lesson-settings"
            class="space-y-3 lg:sticky lg:top-20.25 lg:-mb-14 lg:max-h-lesson-outline lg:self-start lg:overflow-y-auto lg:scrollbar-none"
            aria-label="Lesson settings"
            data-testid="lesson-settings"
          >
            <section class="space-y-3 border border-default bg-default p-4">
              <h2 class="text-base font-semibold">
                Lesson settings
              </h2>
              <LessonFields />
            </section>
            <section class="border border-default bg-default p-4">
              <LessonFiles />
            </section>
          </aside>
        </div>

        <!-- A narrow screen: the same fields in a dialog, opened from the header. -->
        <UModal
          v-if="lesson.type === 'document' && !wide"
          v-model:open="dialogOpen"
          title="Lesson settings"
        >
          <template #body>
            <div
              class="space-y-6"
              data-testid="lesson-settings-dialog"
            >
              <LessonFields />
              <USeparator />
              <LessonFiles />
            </div>
          </template>
        </UModal>

        <LessonPreview
          v-if="lesson.type === 'document'"
          v-model:open="previewOpen"
          :lesson-id="lessonId"
          :read="previewText"
        />

        <LessonQuizEditor
          v-if="lesson.type === 'quiz'"
          class="mt-6"
          :lesson-id="lessonId"
          @lesson-version="applyQuestionOrderBump"
        />
      </div>
    </UContainer>
  </UForm>
</template>
