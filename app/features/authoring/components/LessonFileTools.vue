<script setup lang="ts">
import { LESSON_FORMAT_CHECK_MAX_BYTES, parseLessonFile } from "#shared/documents/lesson-file";
import type { LessonFileProblem, LessonFrontMatter } from "#shared/documents/lesson-file";
import { useRpc } from "~/utils/rpc";
import { IGNORED_SLUG_NOTE, describeImport, hasSlugLine, isOlderFile, versionNote } from "~/features/authoring/utils/lesson-import";
import type { ImportCurrent, ImportRow } from "~/features/authoring/utils/lesson-import";
import { lessonFileProblemMessage } from "~/features/authoring/utils/messages";
import { useAuthorErrors } from "~/features/authoring/composables/useAuthorErrors";

// Export .md and Import .md for a document lesson (M18, decision 0052). Export downloads the saved lesson as a lesson
// file (lesson.exportDocument). Import reads a file picked or dropped here with the same reader the public check uses
// (parseLessonFile), shows what would change, and only after the author confirms hands the values to the page, which
// loads them unsaved. Nothing is stored here: saving goes through the page's normal Save (lesson.update with the
// version, so a stale file gets 409).

const props = defineProps<{
  lessonId: string;
  current: ImportCurrent;
  /** The version the page holds: what a file with no version of its own is saved against. */
  loadedVersion: number;
  /** The form or the text has edits that loading a file would replace. */
  unsaved: boolean;
  disabled: boolean;
}>();
/** `replaceAnyway`: an older file the author chose to put over the lesson; the page loads it against its own version. */
const emit = defineEmits<{ load: [file: { frontMatter: LessonFrontMatter; body: string; replaceAnyway: boolean }] }>();

const { report } = useAuthorErrors();
const toast = useToast();

const input = useTemplateRef<HTMLInputElement>("input");
const exporting = ref(false);
const dragging = ref(false);
const note = ref<string | null>(null);

interface Review {
  fileName: string;
  problems: LessonFileProblem[];
  frontMatter: LessonFrontMatter | null;
  body: string;
  rows: ImportRow[];
}
const review = ref<Review | null>(null);
const EXPORT_URL_LIFETIME_MS = 30_000;
const reviewOpen = computed({
  get: () => review.value !== null,
  set: (open: boolean) => {
    if (!open) review.value = null;
  },
});

async function exportFile() {
  exporting.value = true;
  note.value = null;
  try {
    const file = await useRpc().lesson.exportDocument({ id: props.lessonId });
    const url = URL.createObjectURL(new Blob([file.text], { type: "text/markdown;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = file.fileName;
    link.click();
    // Revoked a little later: Firefox can cancel a download whose address is revoked during the click.
    setTimeout(() => URL.revokeObjectURL(url), EXPORT_URL_LIFETIME_MS);
    toast.add({ title: `Exported ${file.fileName}` });
  } catch (error) {
    await report(error);
  } finally {
    exporting.value = false;
  }
}

async function readFile(file: File) {
  note.value = null;
  if (file.size > LESSON_FORMAT_CHECK_MAX_BYTES) {
    note.value = `${file.name} is too large to import (256 KB at most).`;
    return;
  }
  try {
    const parsed = await parseLessonFile({ text: await file.text() });
    review.value = {
      fileName: file.name,
      problems: parsed.problems,
      frontMatter: parsed.frontMatter,
      body: parsed.body,
      rows: parsed.frontMatter ? describeImport({ frontMatter: parsed.frontMatter, body: parsed.body, current: props.current }) : [],
    };
  } catch {
    // The file couldn't be read, or the reader's code didn't load (a dropped connection).
    note.value = `${file.name} couldn't be read. Check the connection and try again.`;
  }
}

function onPick(event: Event) {
  const target = event.target as HTMLInputElement;
  const file = target.files?.[0];
  target.value = "";
  if (file) void readFile(file);
}

function onDrop(event: DragEvent) {
  dragging.value = false;
  const file = event.dataTransfer?.files[0];
  if (file && !props.disabled) void readFile(file);
}

/** A slug line is read and ignored: say so once, quietly, so the author isn't left wondering. */
const slugNote = computed(() => (review.value?.frontMatter && hasSlugLine(review.value.frontMatter) ? IGNORED_SLUG_NOTE : null));

/** A file from another version than the page's: say now what Save will do (importVersion). */
const staleNote = computed(() =>
  review.value?.frontMatter ? versionNote({ fileVersion: review.value.frontMatter.version, loadedVersion: props.loadedVersion }) : null,
);

/** The file was written from an older version of the lesson than this page holds. */
const olderFile = computed(() =>
  review.value?.frontMatter ? isOlderFile({ fileVersion: review.value.frontMatter.version, loadedVersion: props.loadedVersion }) : false,
);

function confirmLoad(replaceAnyway = false) {
  const loaded = review.value;
  if (!loaded?.frontMatter || props.disabled) return;
  emit("load", { frontMatter: loaded.frontMatter, body: loaded.body, replaceAnyway });
  review.value = null;
}

const hasVersion = computed(() => review.value?.frontMatter?.version !== undefined);
</script>

<template>
  <div
    :class="dragging ? 'outline outline-offset-8 outline-dashed outline-accented' : undefined"
    data-testid="lesson-file-tools"
    @dragover.prevent="dragging = !disabled"
    @dragleave="dragging = false"
    @drop.prevent="onDrop"
  >
    <div>
      <h3 class="text-sm font-medium">
        Lesson as a file (.md)
      </h3>
      <p class="text-xs text-muted">
        Import doesn't save yet. You can drop a file here.
      </p>
    </div>
    <div class="mt-2 flex flex-wrap items-center gap-2">
      <UButton
        color="neutral"
        variant="outline"
        size="sm"
        icon="i-lucide-download"
        label="Export .md"
        :loading="exporting"
        data-testid="lesson-file-export"
        @click="exportFile"
      />
      <input
        ref="input"
        type="file"
        class="hidden"
        accept=".md,text/markdown,text/plain"
        data-testid="lesson-file-input"
        @change="onPick"
      >
      <UButton
        color="neutral"
        variant="outline"
        size="sm"
        icon="i-lucide-upload"
        label="Import .md"
        :disabled="disabled"
        data-testid="lesson-file-import"
        @click="input?.click()"
      />
    </div>
    <div aria-live="polite">
      <UAlert
        v-if="note"
        class="mt-2"
        color="warning"
        variant="subtle"
        :title="note"
        data-testid="lesson-file-note"
      />
    </div>

    <UModal
      v-model:open="reviewOpen"
      :title="`Import ${review?.fileName ?? 'lesson file'}`"
      :description="review?.problems.length ? 'This file can\'t be loaded yet.' : 'Nothing is saved until you press Save.'"
      :ui="{ footer: 'justify-end' }"
    >
      <template #body>
        <div
          v-if="review"
          class="space-y-3"
          data-testid="lesson-file-review"
        >
          <template v-if="review.problems.length > 0">
            <p class="text-sm">
              Fix {{ review.problems.length === 1 ? "this" : "these" }} in the file, then import it again:
            </p>
            <ul class="list-disc space-y-1 pl-5 text-sm">
              <li
                v-for="(problem, index) in review.problems"
                :key="index"
                data-testid="lesson-file-problem"
              >
                {{ lessonFileProblemMessage(problem) }}
              </li>
            </ul>
          </template>
          <template v-else>
            <ul class="divide-y divide-default border border-default text-sm">
              <li
                v-for="row in review.rows"
                :key="row.label"
                class="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-3 py-2"
                :data-testid="`lesson-file-row-${row.label.toLowerCase()}`"
              >
                <span class="w-24 shrink-0 font-semibold">{{ row.label }}</span>
                <span
                  v-if="row.status === 'changed'"
                  class="text-muted"
                >{{ row.from }} → <span class="text-default">{{ row.to }}</span></span>
                <span
                  v-else
                  class="text-muted"
                >{{ row.status === "same" ? "no change" : "kept: not in the file" }}</span>
              </li>
            </ul>
            <p
              v-if="slugNote"
              class="text-sm text-muted"
              data-testid="lesson-file-slug-note"
            >
              {{ slugNote }}
            </p>
            <UAlert
              v-if="staleNote"
              color="warning"
              variant="subtle"
              :title="staleNote"
              data-testid="lesson-file-stale"
            />
            <UAlert
              v-if="!hasVersion"
              color="warning"
              variant="subtle"
              title="This file can't tell if the lesson changed"
              description="It doesn't say when it was written, so saving it replaces the lesson's current text."
            />
            <p
              v-if="unsaved"
              class="text-sm text-muted"
            >
              Your unsaved changes in this lesson are replaced by the file.
            </p>
          </template>
        </div>
      </template>
      <template #footer>
        <UButton
          color="neutral"
          variant="outline"
          :label="review?.frontMatter ? 'Cancel' : 'Close'"
          data-testid="lesson-file-cancel"
          @click="reviewOpen = false"
        />
        <UButton
          v-if="review?.frontMatter && !olderFile"
          :label="hasVersion ? 'Load into the editor' : 'Replace the current text'"
          :disabled="disabled"
          data-testid="lesson-file-load"
          @click="confirmLoad()"
        />
        <UButton
          v-if="olderFile"
          label="Replace anyway"
          :disabled="disabled"
          data-testid="lesson-file-replace-anyway"
          @click="confirmLoad(true)"
        />
      </template>
    </UModal>
  </div>
</template>
