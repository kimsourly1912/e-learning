import type { ShallowRef } from "vue";
import type { LessonView } from "#shared/contracts/lesson";
import { lessonPdfFileSchema } from "#shared/courses";
import type LessonBodyEditor from "~/features/authoring/components/LessonBodyEditor.vue";
import type LessonQuizEditor from "~/features/authoring/components/LessonQuizEditor.vue";
import { useAuthorErrors } from "~/features/authoring/composables/useAuthorErrors";
import { useCourseUpdateGate } from "~/features/authoring/composables/useCourseUpdateGate";
import type { LessonEditFormData } from "~/features/authoring/schemas/form-schemas";
import { lessonDetailsToRequest, lessonToDetails } from "~/features/authoring/schemas/lesson-details";
import type { LessonDetailsState } from "~/features/authoring/schemas/lesson-details";
import { importVersion, importedFields } from "~/features/authoring/utils/lesson-import";
import type { ImportCurrent, LoadedLessonFile } from "~/features/authoring/utils/lesson-import";
import { isOwnChange } from "~/features/authoring/utils/lesson-version";
import { missingImageNumbers, missingImageSrcs } from "~/features/authoring/utils/missing-images";
import { refusedProblems } from "~/features/authoring/utils/refused-problems";
import { useAuthorDraft } from "~/utils/author-leave";
import { rpcErrorCode, useRpc } from "~/utils/rpc";

export interface LessonEditorOptions {
  courseId: string;
  lessonId: string;
  /** The page's template ref to the text's editor: null until a document lesson is drawn. */
  bodyEditor: Readonly<ShallowRef<InstanceType<typeof LessonBodyEditor> | null>>;
  /** The page's template ref to the questions: null unless the lesson is a quiz. */
  quizEditor: Readonly<ShallowRef<InstanceType<typeof LessonQuizEditor> | null>>;
}

/**
 * The lesson an author edits, its form and text, and the version they were filled from. They are one unit on purpose:
 * together they decide which version a save sends, and two owners of that rule would let an old save overwrite newer
 * work. So only this file writes to them, except `form` and `documentBody`, which the fields and the text's editor fill.
 *
 * The form remembers the lesson version it was filled from. A save from an older tab gets 409: the page keeps the
 * author's title, length, video and document text as typed, and replaces them with the latest version only when the
 * author chooses to, so a long document is never thrown away. A document is stored as Markdown and edited only in the
 * visual editor (M17, decision 0053); a save with anything not allowed is refused, with each problem shown on its block
 * or in the list.
 */
export function useLessonEditor(options: LessonEditorOptions) {
  const { courseId, lessonId, bodyEditor, quizEditor } = options;
  const { checkUpload, report, messageFor } = useAuthorErrors();
  const toast = useToast();

  const lesson = ref<LessonView | null>(null);
  /** The published lesson, shown read-only while the course has no update. */
  const liveLesson = ref<LessonView | null>(null);
  /** Why this lesson can't be shown at all (not yours, or gone). */
  const blocked = ref<string | null>(null);
  /**
   * A save, or a PDF change (attach or remove), is on its way. Only one runs at a time: both send the version this page
   * holds, so the second would get a 409 for the page's own change.
   */
  const saving = ref(false);
  const uploading = ref(false);
  const form = reactive<LessonDetailsState>({ title: "", durationSeconds: 0, videoLink: "", description: "" });
  /** The lesson's Markdown: as last saved, or as a loaded file has it. The visual editor holds what is typed. */
  const documentBody = ref("");
  /** The Markdown the server has (what a save without changes would send). */
  const savedBody = ref("");
  const savedForm = ref("");
  /** The fields next to the text (title, length, description...), as filled and as typed. */
  const savedFields = ref("");
  const currentFields = computed(() => JSON.stringify(form));
  const currentForm = computed(() => JSON.stringify({ ...form, documentBody: documentBody.value }));
  const unsaved = computed(() => !!savedForm.value && (currentForm.value !== savedForm.value || bodyEditor.value?.visualDirty === true));
  useAuthorDraft(() => unsaved.value);
  /** Changes with each fresh start of the editor (loading the latest version), which opens it again from the saved text. */
  const editorKey = ref(0);
  /** The version a save sends. */
  const formVersion = ref(0);
  /**
   * The version the form was filled from, moved along by this tab's own PDF changes. A file with no version of its own is
   * saved against this one.
   */
  const filledVersion = ref(0);
  /** The form holds an older version than the lesson shown: after a 409, or an answer that holds another tab's save. */
  const conflict = ref(false);
  /** The form holds a loaded file (Import .md), so a 409 is worded for it. Cleared when the page is filled again. */
  const fromFile = ref(false);
  /**
   * The last save refused with 409 IMAGE_MISSING: the Markdown it sent and the addresses in it that the daily cleanup
   * removed. The edits stay as typed.
   */
  const refusedImages = ref<{ markdown: string; srcs: string[] } | null>(null);
  /** Where those images sit in the text that save sent. They stay until the next save, whatever is typed meanwhile. */
  const missingNumbers = computed(() => (refusedImages.value ? missingImageNumbers(refusedImages.value) : []));
  /**
   * A course that has left draft is edited through its update (M23), so without one the page shows a way back to the
   * course instead of an editor whose every save would be refused.
   */
  const gate = useCourseUpdateGate(courseId);

  /** What Import .md compares a file with: the form as it is now, and the length the lesson has saved. */
  const importCurrent = computed<ImportCurrent>(() => ({
    title: form.title,
    description: form.description,
    durationSeconds: form.durationSeconds,
    savedDurationSeconds: lesson.value?.durationSeconds ?? form.durationSeconds,
    body: documentBody.value,
  }));

  /** Fills the page from this lesson, whatever was typed. It leaves `conflict` to its callers. */
  function fill(view: LessonView) {
    lesson.value = view;
    Object.assign(form, lessonToDetails(view));
    documentBody.value = view.documentBody ?? "";
    savedBody.value = documentBody.value;
    savedFields.value = currentFields.value;
    formVersion.value = view.version;
    filledVersion.value = view.version;
    fromFile.value = false;
    refusedImages.value = null;
    savedForm.value = currentForm.value;
  }

  async function load() {
    // Both at once: the lesson is read the same way whether or not it can be edited. It is shown only when both are
    // known, so the page is drawn in one step.
    const [, read] = await Promise.allSettled([gate.load(), useRpc().lesson.get({ id: lessonId })]);
    if (gate.needsUpdate.value) {
      // No update yet: the lesson is shown as learners see it, read-only (the server allows reading it). If it can't be
      // read, the page's notice still says how to get to an editor, which is not worth an error here.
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

  /** An answer that holds another tab's save too: the form keeps its text and its version, so its next save gets a 409. */
  function showNewerLesson(view: LessonView) {
    lesson.value = view;
    conflict.value = true;
  }

  /** The author chose to drop their edits and continue from the latest version. */
  function loadLatest() {
    if (lesson.value) fill(lesson.value);
    editorKey.value += 1;
    conflict.value = false;
  }

  async function saveLesson(details: LessonEditFormData) {
    if (!lesson.value || saving.value) return;
    if (uploading.value) {
      toast.add({ title: "Wait for the PDF to finish, then save." });
      return;
    }
    const fields = lessonDetailsToRequest({ type: lesson.value.type, details });
    if (!fields) return;
    saving.value = true;
    refusedImages.value = null;
    let body = documentBody.value;
    try {
      // A document's text comes from the visual editor, converted and checked here (a refusal is shown on its block).
      // Nothing changed anywhere: nothing is sent.
      if (lesson.value.type === "document" && bodyEditor.value) {
        const collected = await bodyEditor.value.collect();
        if (!collected.ok) return;
        body = collected.markdown;
      }
      if (lesson.value.type === "document" && currentFields.value === savedFields.value && body === savedBody.value) {
        toast.add({ title: "No changes to save" });
        return;
      }
      const sent = formVersion.value;
      const view = await useRpc().lesson.update({
        id: lessonId,
        expectedVersion: sent,
        ...fields,
        ...(lesson.value.type === "document" ? { documentBody: body } : {}),
      });
      if (!isOwnChange({ sent, answered: view.version })) {
        showNewerLesson(view);
        return;
      }
      fill(view);
      quizEditor.value?.adoptLessonVersion({ previous: sent, next: view.version });
      await bodyEditor.value?.rebase(view.documentBody ?? "");
      conflict.value = false;
      toast.add({ title: "Lesson saved" });
    } catch (error) {
      // IMAGE_MISSING shows in the notice above the editor, so no toast repeats it; when none of its addresses is in the
      // text that was sent, there is nothing to point to and it falls back to the toast.
      const refused = { markdown: body, srcs: missingImageSrcs(error) };
      if (missingImageNumbers(refused).length > 0) {
        refusedImages.value = refused;
        return;
      }
      const code = await report(error);
      if (code === "VERSION_CONFLICT") await showLatestAfterConflict();
      if (code === "DOCUMENT_INVALID") bodyEditor.value?.showProblems(refusedProblems(error));
    } finally {
      saving.value = false;
    }
  }

  /**
   * Import .md, after the author confirmed the review: the file's values fill the form and its body goes into the editor,
   * all unsaved. A field the file leaves out keeps its value. Save sends the lower of the file's version and the page's
   * (importVersion), so a file from an older version, or one newer than the page, gets the 409.
   */
  async function loadLessonFile(file: LoadedLessonFile) {
    const { frontMatter, body, replaceAnyway } = file;
    // A save on its way would fill the form from the server when it returns, over the file's title and fields.
    if (saving.value) return;
    Object.assign(form, importedFields({ frontMatter, body, current: importCurrent.value }));
    formVersion.value = importVersion({ fileVersion: frontMatter.version, loadedVersion: filledVersion.value, replaceAnyway });
    fromFile.value = true;
    refusedImages.value = null;
    await bodyEditor.value?.importText({ text: body });
    toast.add({ title: "File loaded. Nothing is saved until you press Save." });
  }

  /**
   * A question reorder is guarded by the lesson version (it covers the question order). If this tab's form held that
   * version, the new one came from this tab, so the form adopts it and a title save doesn't get a false 409. When
   * another tab saved in between, both stay as they are: neither the form nor the lesson shown has that tab's work.
   */
  function applyQuestionOrderBump(bump: { previous: number; next: number }) {
    const { previous, next } = bump;
    if (!isOwnChange({ sent: previous, answered: next })) return;
    if (formVersion.value === previous) formVersion.value = next;
    if (lesson.value?.version === previous) lesson.value = { ...lesson.value, version: next };
  }

  /** A PDF change is guarded by the version it sent, so a form that held that version may adopt the new one. */
  function applyPdfChange(change: { sent: number; view: LessonView }) {
    const { sent, view } = change;
    if (!isOwnChange({ sent, answered: view.version })) {
      showNewerLesson(view);
      return;
    }
    lesson.value = view;
    if (formVersion.value === sent) formVersion.value = view.version;
    // The rest of the lesson didn't change, so a page filled from that version is as good as filled from the new one.
    if (filledVersion.value === sent) filledVersion.value = view.version;
  }

  async function uploadPdf(file: File) {
    // The buttons are off then, but a file window that was already open can still give a file.
    if (saving.value || uploading.value) {
      toast.add({ title: saving.value ? "Wait for the save to finish, then attach the PDF." : "Wait for the PDF to finish, then try again." });
      return;
    }
    if (!lesson.value || !checkUpload({ schema: lessonPdfFileSchema, file })) return;
    uploading.value = true;
    try {
      const sent = lesson.value.version;
      applyPdfChange({ sent, view: await useRpc().lesson.uploadPdf({ id: lessonId, expectedVersion: sent, file }) });
    } catch (error) {
      const code = await report(error);
      if (code === "VERSION_CONFLICT") await showLatestAfterConflict();
    } finally {
      uploading.value = false;
    }
  }

  async function removePdf() {
    if (!lesson.value || saving.value || uploading.value) return;
    uploading.value = true;
    try {
      const sent = lesson.value.version;
      applyPdfChange({ sent, view: await useRpc().lesson.removePdf({ id: lessonId, expectedVersion: sent }) });
    } catch (error) {
      const code = await report(error);
      if (code === "VERSION_CONFLICT") await showLatestAfterConflict();
    } finally {
      uploading.value = false;
    }
  }

  return {
    lesson: shallowReadonly(lesson),
    liveLesson: shallowReadonly(liveLesson),
    blocked: shallowReadonly(blocked),
    saving: shallowReadonly(saving),
    uploading: shallowReadonly(uploading),
    conflict: shallowReadonly(conflict),
    fromFile: shallowReadonly(fromFile),
    editorKey: shallowReadonly(editorKey),
    filledVersion: shallowReadonly(filledVersion),
    courseStatus: shallowReadonly(gate.status),
    archived: shallowReadonly(gate.archived),
    needsUpdate: gate.needsUpdate,
    form,
    documentBody,
    unsaved,
    missingNumbers,
    importCurrent,
    load,
    loadLatest,
    saveLesson,
    loadLessonFile,
    applyQuestionOrderBump,
    uploadPdf,
    removePdf,
  };
}
