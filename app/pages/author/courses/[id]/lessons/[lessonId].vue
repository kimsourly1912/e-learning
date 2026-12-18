<script setup lang="ts">
import { useAuthorDraft } from "~/utils/author-leave";
import type { FormSubmitEvent } from "@nuxt/ui";
import type { LessonView } from "#shared/contracts/lesson";
import type { LessonFrontMatter } from "#shared/documents/lesson-file";
import { lessonPdfFileSchema, parseVideoLink } from "#shared/courses";
import { LESSON_DESCRIPTION_MAX } from "#shared/documents";
import type { DocumentProblem } from "#shared/documents";
import {
  DurationInput,
  FilePickButton,
  LESSON_TYPE_ICONS,
  LessonBodyEditor,
  LessonFileTools,
  LessonQuizEditor,
  authoringErrorMessage,
  importVersion,
  importedFields,
  lessonEditFormSchema,
  missingImageNumbers,
  missingImageSrcs,
  useAuthorErrors,
} from "~/features/authoring";
import type { LessonEditFormData } from "~/features/authoring";
import { rpcErrorCode, useRpc } from "~/utils/rpc";

// One lesson in the author area. The form remembers the lesson version it was filled from. A save from an older
// tab gets 409: the page keeps the author's title, length, video and document text as typed, and replaces them with
// the latest version only when the author chooses to, so a long document is never thrown away. A document is stored as
// Markdown. The author edits it in the visual editor (M17) or, when a lesson can't open there without being changed, in
// the Markdown box; a save with anything not allowed is refused, with each problem shown on its block or in the list.

definePageMeta({ layout: "author" });
useSeoMeta({ title: "Edit lesson · E-learning", robots: "noindex" });

const route = useRoute();
const courseId = String(route.params.id);
const lessonId = String(route.params.lessonId);
const { checkUpload, report, messageFor } = useAuthorErrors();
const toast = useToast();

const lesson = ref<LessonView | null>(null);
const blocked = ref<string | null>(null);
const saving = ref(false);
const uploading = ref(false);
const form = reactive({ title: "", durationSeconds: 0, videoLink: "", slug: "", description: "" });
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
useAuthorDraft(() => !!savedForm.value && (currentForm.value !== savedForm.value || editor.value?.visualDirty === true));
/** Changes with each fresh start of the editor (loading the latest version), which opens it again from the saved text. */
const editorKey = ref(0);
const formVersion = ref(0);
/** The version the form was filled from. A file with no version of its own is saved against this one. */
const filledVersion = ref(0);
/** True after a 409 while the form still holds edits made on an older version. */
const conflict = ref(false);
/** Addresses from a 409 IMAGE_MISSING: the save added images the daily cleanup removed. The edits stay as typed. */
const missingSrcs = ref<string[]>([]);
/** Where those images sit in the document now; empty once the author has deleted them all. */
const missingNumbers = computed(() => missingImageNumbers(documentBody.value, missingSrcs.value));

const schema = computed(() => lessonEditFormSchema(lesson.value?.type ?? "document"));
const VIDEO_LINKS = { youtube: "https://www.youtube.com/watch?v=", vimeo: "https://vimeo.com/", stream: "" } as const;

function fill(view: LessonView) {
  lesson.value = view;
  form.title = view.title;
  form.durationSeconds = view.durationSeconds;
  form.videoLink = view.video ? `${VIDEO_LINKS[view.video.source]}${view.video.ref}` : "";
  form.slug = view.slug;
  form.description = view.description;
  documentBody.value = view.documentBody ?? "";
  savedBody.value = documentBody.value;
  savedFields.value = currentFields.value;
  formVersion.value = view.version;
  filledVersion.value = view.version;
  savedForm.value = currentForm.value;
}

async function load() {
  try {
    fill(await useRpc().lesson.get({ id: lessonId }));
  } catch (error) {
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
  const { title, durationSeconds, videoLink, slug, description } = event.data;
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
      ...(lesson.value.type === "document" ? { slug, description, documentBody: body } : {}),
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

/** What Import .md compares a file with: the form as it is now, and the length the lesson has saved. */
const importCurrent = computed(() => ({
  title: form.title,
  slug: form.slug,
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
async function loadLessonFile(file: { frontMatter: LessonFrontMatter; body: string }) {
  const { frontMatter, body } = file;
  // A save on its way would fill the form from the server when it returns, over the file's title and fields.
  if (saving.value) return;
  Object.assign(form, importedFields({ frontMatter, body, current: importCurrent.value }));
  formVersion.value = importVersion({ fileVersion: frontMatter.version, loadedVersion: filledVersion.value });
  missingSrcs.value = [];
  await editor.value?.importText({ text: body });
  toast.add({ title: "File loaded. Nothing is saved until you press Save lesson." });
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
function applyQuestionOrderBump(previous: number, next: number) {
  if (formVersion.value === previous) formVersion.value = next;
  if (lesson.value?.version === previous) lesson.value = { ...lesson.value, version: next };
}

/** A PDF change is guarded by the version this tab holds, so the form may adopt the new version. */
function applyPdfChange(view: LessonView) {
  const ownBump = lesson.value !== null && formVersion.value === lesson.value.version;
  lesson.value = view;
  if (ownBump) formVersion.value = view.version;
}

async function uploadPdf(file: File) {
  if (!lesson.value || !checkUpload(lessonPdfFileSchema, file)) return;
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
  <UContainer class="max-w-4xl">
    <AuthorPageHeader
      title="Edit lesson"
      :back="{ to: `/author/courses/${courseId}`, label: 'Back to the course' }"
    >
      <template
        v-if="lesson"
        #badges
      >
        <UBadge
          variant="outline"
          color="neutral"
          :icon="LESSON_TYPE_ICONS[lesson.type]"
        >
          {{ lesson.type }}
        </UBadge>
      </template>
    </AuthorPageHeader>

    <UAlert
      v-if="blocked"
      color="warning"
      variant="subtle"
      :title="blocked"
    />
    <LoadingSkeleton
      v-else-if="!lesson"
      label="Loading the lesson"
      class="space-y-4"
      data-testid="lesson-editor-loading"
    >
      <SkeletonPanel
        :fields="3"
        :button="false"
      />
      <SkeletonPanel
        :fields="0"
        textarea
      />
    </LoadingSkeleton>

    <template v-else>
      <UForm
        :schema="schema"
        :state="form"
        class="space-y-4"
        @submit="save"
      >
        <div
          v-if="conflict"
          class="space-y-2"
          data-testid="version-conflict"
        >
          <UAlert
            color="warning"
            variant="subtle"
            title="This lesson changed in another tab or window"
            description="Your unsaved changes are still below, but they can't be saved over the newer version. Copy anything you want to keep, then load the latest version."
          />
          <UButton
            type="button"
            color="warning"
            variant="outline"
            label="Load the latest version"
            @click="loadLatest"
          />
        </div>

        <section class="space-y-4 border border-default bg-default p-5">
          <h2 class="text-base font-semibold">
            Basics
          </h2>
          <UFormField
            label="Title"
            name="title"
          >
            <UInput
              v-model="form.title"
              maxlength="120"
              class="w-full"
            />
          </UFormField>

          <template v-if="lesson.type === 'document'">
            <UFormField
              label="Slug"
              name="slug"
              :help="lesson.slugLocked ? 'The slug can\'t change after the course was first published, so old links keep working.' : 'The address of this lesson in the course. Lower-case letters, numbers and hyphens.'"
            >
              <UInput
                v-model="form.slug"
                maxlength="80"
                :disabled="lesson.slugLocked"
                class="w-full"
                data-testid="lesson-slug"
              />
            </UFormField>
            <UFormField
              label="Description (optional)"
              name="description"
              :help="`${form.description.length} / ${LESSON_DESCRIPTION_MAX}. Shown under the title in search results.`"
            >
              <UTextarea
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
          />
        </section>

        <template v-if="lesson.type === 'document'">
          <section class="space-y-4 border border-default bg-default p-5">
            <h2 class="text-base font-semibold">
              Content
            </h2>
            <UAlert
              v-if="missingNumbers.length > 0"
              color="error"
              variant="subtle"
              :title="authoringErrorMessage('IMAGE_MISSING')"
              :description="`Not saved yet. Missing: ${missingNumbers.map((n) => `image ${n}`).join(', ')}, counting from the top. Your edits are still here.`"
              role="alert"
              data-testid="missing-images"
            />
            <LessonFileTools
              :lesson-id="lessonId"
              :current="importCurrent"
              :loaded-version="filledVersion"
              :slug-locked="lesson.slugLocked"
              :unsaved="hasUnsavedChanges"
              :disabled="!editor?.ready || saving"
              @load="loadLessonFile"
            />
            <LessonBodyEditor
              :key="editorKey"
              ref="editor"
              v-model="documentBody"
              :lesson-id="lessonId"
            />
          </section>

          <section class="space-y-3 border border-default bg-default p-5">
            <div>
              <h2 class="text-base font-semibold">
                PDF for download (optional)
              </h2>
              <p class="mt-1 text-xs text-muted">
                At most 10 MB. Signed-in learners will download it.
              </p>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <a
                v-if="lesson.pdfUrl"
                :href="lesson.pdfUrl"
                class="inline-flex items-center gap-1 text-sm underline"
              >
                <UIcon
                  name="i-lucide-file-text"
                  class="size-4"
                />
                Download the attached PDF
              </a>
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
          </section>
        </template>

        <div class="flex flex-wrap items-center gap-3 border border-default bg-default px-5 py-3">
          <UButton
            type="submit"
            :loading="saving"
          >
            Save lesson
          </UButton>
          <p
            v-if="lesson.type === 'quiz'"
            class="text-sm text-muted"
          >
            Questions save on their own, below.
          </p>
        </div>
      </UForm>

      <LessonQuizEditor
        v-if="lesson.type === 'quiz'"
        class="mt-6"
        :lesson-id="lessonId"
        @lesson-version="applyQuestionOrderBump"
      />
    </template>
  </UContainer>
</template>
