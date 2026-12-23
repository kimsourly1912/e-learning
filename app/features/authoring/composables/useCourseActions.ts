import type { CourseReplaceFromFileOutput } from "#shared/contracts/course";
import { useAuthorErrors } from "~/features/authoring/composables/useAuthorErrors";
import type { CourseEditor } from "~/features/authoring/composables/useCourseEditor";
import { useImportNotes } from "~/features/authoring/composables/useImportNotice";
import { examSwitchOnRefusedMessage } from "~/features/authoring/utils/messages";
import { useAuthorLeaveGuard } from "~/utils/author-leave";
import { useConfirm } from "~/utils/confirm";
import { rpcErrorCode, rpcPoolShortfall, useRpc } from "~/utils/rpc";

/**
 * What an author does to the course besides saving its details. It changes the course only through the editor's
 * functions, which keep the form and its version right. The cover and the exam switch run through its `runChange`, so
 * neither runs beside a save or beside the other; the rest have their own busy flag.
 *
 * Which version a call sends: `liveVersion` for Start update, Publish, Unpublish and Publish again, which act on the
 * published course; `version` for the rest. Delete is one of the rest: only a draft can be deleted, and there both are
 * the same number.
 *
 * After the question before remove cover, unpublish and delete, the checks run again: things may change while the author
 * reads it.
 */
export function useCourseActions(editor: CourseEditor) {
  const { report } = useAuthorErrors();
  const toast = useToast();
  const askConfirm = useConfirm();
  const leaveGuard = useAuthorLeaveGuard();
  const {
    courseId,
    course,
    changing,
    hasUnsavedChanges,
    reloadCourse,
    showCourse,
    applyCourse,
    showLatestAfterConflict,
    canChange,
    runChange,
  } = editor;

  const savingCover = computed(() => (changing.value === "upload" || changing.value === "remove" ? changing.value : null));
  /** The cover is being uploaded or removed: the course version is about to change. */
  const uploading = computed(() => savingCover.value !== null);
  const publishing = ref(false);
  const switchingExam = computed(() => changing.value === "exam");
  /** Why the last try to turn the exam on was refused (a pool that is too small), shown under the switch. */
  const examSwitchError = ref<string | null>(null);
  /** The review dialog before publishing is open. */
  const reviewing = ref(false);
  /** The "Replace from course file" dialog is open. */
  const replaceOpen = ref(false);
  const starting = ref(false);
  const pendingNotes = useImportNotes();

  /** Why "Replace" and "Publish again" are off right now, or undefined when they can be used. */
  const busyReason = computed(() => {
    if (hasUnsavedChanges.value) return "Save or discard your edits first";
    if (uploading.value) return "Wait for the cover image to finish saving";
    return undefined;
  });

  /** Start update: copies the published course into a private update. Guarded by the published course's version. */
  async function startUpdate() {
    if (!course.value || starting.value) return;
    starting.value = true;
    try {
      const view = await useRpc().courseUpdate.start({ courseId, expectedVersion: course.value.liveVersion });
      showCourse(view);
      toast.add({ title: "Update started" });
    } catch (error) {
      const code = await report(error);
      // A double press, or another tab started it: show the editor. A stale version: show the latest course.
      if (code === "UPDATE_ALREADY_OPEN" || code === "VERSION_CONFLICT") await reloadCourse();
    } finally {
      starting.value = false;
    }
  }

  /**
   * Turns the final exam on or off (M21). Sends the saved details with the course version this tab holds, like a cover
   * change, so unsaved edits in the form stay untouched. The server checks the pool when turning on a course that left
   * draft: the refusal is shown in words under the switch and the switch stays where it was.
   */
  async function sendExamEnabled(enabled: boolean) {
    const current = course.value;
    if (!current || enabled === current.examEnabled) return;
    examSwitchError.value = null;
    try {
      const view = await useRpc().course.update({
        id: courseId,
        expectedVersion: current.version,
        title: current.title,
        summary: current.summary,
        description: current.description,
        categoryId: current.categoryId,
        examEnabled: enabled,
      });
      applyCourse({ next: view, ownVersionBump: true });
      toast.add({ title: enabled ? "Final exam turned on" : "Final exam turned off" });
    } catch (error) {
      if (rpcErrorCode(error) === "EXAM_POOL_TOO_SMALL") {
        examSwitchError.value = examSwitchOnRefusedMessage(rpcPoolShortfall(error));
      } else {
        const code = await report(error);
        if (code === "VERSION_CONFLICT") await showLatestAfterConflict();
      }
    }
  }

  function setExamEnabled(enabled: boolean) {
    return runChange({ change: "exam", run: () => sendExamEnabled(enabled) });
  }

  async function sendCover(file: File) {
    if (!course.value) return;
    try {
      applyCourse({
        next: await useRpc().course.uploadCover({ id: courseId, expectedVersion: course.value.version, file }),
        ownVersionBump: true,
      });
      toast.add({ title: "Cover image saved" });
    } catch (error) {
      const code = await report(error);
      if (code === "VERSION_CONFLICT") await showLatestAfterConflict();
    }
  }

  function uploadCover(file: File) {
    return runChange({ change: "upload", run: () => sendCover(file) });
  }

  async function sendCoverRemoval() {
    if (!course.value) return;
    try {
      applyCourse({
        next: await useRpc().course.removeCover({ id: courseId, expectedVersion: course.value.version }),
        ownVersionBump: true,
      });
      toast.add({ title: "Cover image removed" });
    } catch (error) {
      const code = await report(error);
      if (code === "VERSION_CONFLICT") await showLatestAfterConflict();
    }
  }

  async function removeCover() {
    if (!course.value || !canChange("remove")) return;
    const confirmed = await askConfirm({
      title: "Remove the cover image?",
      description: course.value.update
        ? "Your update will have no cover. Learners keep seeing the current one until you publish."
        : "The course will have no cover until you upload another image.",
      confirmLabel: "Remove cover",
      icon: "i-lucide-trash-2",
    });
    if (confirmed) await runChange({ change: "remove", run: sendCoverRemoval });
  }

  /** Publish or unpublish. Guarded by the published course's version, so an open update may hold another tab's work. */
  async function changeStatus(to: "published" | "unpublished") {
    if (!course.value) return;
    if (to === "published" && (course.value.takenDown || hasUnsavedChanges.value || uploading.value || course.value.publishProblems.length > 0)) return;
    if (to === "unpublished") {
      const confirmed = await askConfirm({
        title: "Unpublish this course?",
        description: "It leaves the catalog. Learners who started it can still finish it.",
        confirmLabel: "Unpublish",
        icon: "i-lucide-eye-off",
      });
      if (!confirmed || !course.value) return;
    }
    publishing.value = true;
    try {
      // The published course's own version, not the update's.
      const input = { id: courseId, expectedVersion: course.value.liveVersion };
      const view = to === "published" ? await useRpc().course.publish(input) : await useRpc().course.unpublish(input);
      applyCourse({ next: view, ownVersionBump: true });
      reviewing.value = false;
      toast.add({ title: to === "published" ? "Course published" : "Course unpublished" });
    } catch (error) {
      const code = await report(error);
      if (code === "VERSION_CONFLICT" || code === "INVALID_STATE" || code === "COURSE_NOT_READY" || code === "COURSE_TAKEN_DOWN") await showLatestAfterConflict();
    } finally {
      publishing.value = false;
    }
  }

  /**
   * "Replace from course file" (M22, M23). A draft is replaced in place. A course that has left draft gets the file in
   * its private update (started if none is open). Unsaved edits would be lost, so they come first.
   */
  async function askReplace() {
    if (!course.value || busyReason.value) return;
    const draft = course.value.status === "draft";
    const confirmed = await askConfirm(draft
      ? {
          title: "Replace this draft from a course file?",
          description: "This replaces all lessons, quizzes and exam questions in this draft. The course address stays the same.",
          confirmLabel: "Choose a file",
          icon: "i-lucide-replace",
        }
      : {
          title: "Replace from a course file?",
          description: "The file goes into a private update of this course, started now if none is open. It replaces everything in the update. Learners see nothing until you publish it.",
          confirmLabel: "Choose a file",
          icon: "i-lucide-replace",
        });
    if (confirmed) replaceOpen.value = true;
  }

  /** The draft or update was replaced: show the new course and what the file left to do, like after an import. */
  async function onReplaced(result: CourseReplaceFromFileOutput) {
    try {
      const view = await useRpc().course.get({ id: courseId });
      applyCourse({ next: view, ownVersionBump: false });
      pendingNotes.value = { courseId, notes: result.notes, replaced: true };
      toast.add({ title: view.status === "draft" ? "Draft replaced from the course file" : "Update replaced from the course file" });
    } catch (error) {
      await report(error);
    }
  }

  async function deleteCourse() {
    if (!course.value) return;
    const confirmed = await askConfirm({
      title: "Delete this draft?",
      description: `"${course.value.title}" will be deleted with all its sections and lessons. This can't be undone.`,
      confirmLabel: "Delete draft",
    });
    if (!confirmed || !course.value) return;
    try {
      await useRpc().course.delete({ id: courseId, expectedVersion: course.value.version });
      const leave = async () => navigateTo("/author");
      await (leaveGuard ? leaveGuard.withoutPrompt(leave) : leave());
    } catch (error) {
      const code = await report(error);
      if (code === "VERSION_CONFLICT") await showLatestAfterConflict();
    }
  }

  return {
    savingCover,
    uploading,
    publishing: shallowReadonly(publishing),
    switchingExam,
    examSwitchError: shallowReadonly(examSwitchError),
    starting: shallowReadonly(starting),
    busyReason,
    reviewing,
    replaceOpen,
    startUpdate,
    setExamEnabled,
    uploadCover,
    removeCover,
    changeStatus,
    askReplace,
    onReplaced,
    deleteCourse,
  };
}
