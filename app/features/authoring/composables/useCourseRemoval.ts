import { useAuthorErrors } from "~/features/authoring/composables/useAuthorErrors";
import type { useCourseActions } from "~/features/authoring/composables/useCourseActions";
import type { CourseEditor } from "~/features/authoring/composables/useCourseEditor";
import { deleteRefusal } from "~/features/authoring/utils/course-editor";
import { useAuthorLeaveGuard } from "~/utils/author-leave";
import { useConfirm } from "~/utils/confirm";
import { useRpc } from "~/utils/rpc";

interface UseCourseRemovalOptions {
  editor: CourseEditor;
  /** Why a change of the course has to wait (useCourseActions). */
  busyReason: ReturnType<typeof useCourseActions>["busyReason"];
}

/**
 * Archive, restore and permanent delete of the course on the page (decision 0086). All three act on the course itself, so
 * they send `liveVersion`, never an open update's version. The server decides; this only says beforehand what it would
 * refuse.
 */
export function useCourseRemoval(options: UseCourseRemovalOptions) {
  const { editor, busyReason } = options;
  const { courseId, course, showCourse, showLatestAfterConflict } = editor;
  const { report } = useAuthorErrors();
  const toast = useToast();
  const askConfirm = useConfirm();
  const leaveGuard = useAuthorLeaveGuard();

  const archiving = ref(false);
  const deleting = ref(false);
  const deleteOpen = ref(false);
  /** Whether learners ever started the course; null while unknown (the server still refuses the delete). */
  const hasLearners = ref<boolean | null>(null);
  /** Why the course can't be deleted now, or null when it can. */
  const cannotDelete = computed(() => (course.value ? deleteRefusal({ course: course.value, hasLearners: hasLearners.value }) : null));

  async function checkLearners() {
    try {
      hasLearners.value = (await useRpc().course.hasLearners({ id: courseId })).hasLearners;
    } catch {
      hasLearners.value = null;
    }
  }

  // No learner can open a draft, so there is nothing to ask.
  watch(() => course.value?.status, (status) => {
    if (status && status !== "draft") void checkLearners();
  }, { immediate: true });

  /** After a refusal: show the course as it is now, so the page says why. */
  async function afterRefusal(error: unknown) {
    const code = await report(error);
    if (code === "COURSE_HAS_LEARNERS") hasLearners.value = true;
    if (code === "VERSION_CONFLICT" || code === "INVALID_STATE" || code === "COURSE_TAKEN_DOWN") await showLatestAfterConflict();
  }

  async function archive() {
    if (!course.value || archiving.value || busyReason.value) return;
    const published = course.value.status === "published";
    const confirmed = await askConfirm({
      title: `Archive "${course.value.title}"?`,
      description: published
        ? "It leaves the catalog and moves to Archived. Learners who started it can still finish it. You can't edit it until you restore it."
        : "It moves to Archived. You can't edit it until you restore it.",
      confirmLabel: "Archive",
      icon: "i-lucide-archive",
    });
    // An edit may have started while the question was open.
    if (!confirmed || !course.value || busyReason.value) return;
    archiving.value = true;
    try {
      showCourse(await useRpc().course.archive({ id: courseId, expectedVersion: course.value.liveVersion }));
      toast.add({ title: "Course archived" });
    } catch (error) {
      await afterRefusal(error);
    } finally {
      archiving.value = false;
    }
  }

  async function restore() {
    if (!course.value || archiving.value) return;
    archiving.value = true;
    try {
      showCourse(await useRpc().course.restore({ id: courseId, expectedVersion: course.value.liveVersion }));
      toast.add({ title: "Course restored" });
    } catch (error) {
      await afterRefusal(error);
    } finally {
      archiving.value = false;
    }
  }

  /** The author typed the title in the dialog. */
  async function deleteCourse() {
    if (!course.value || deleting.value) return;
    deleting.value = true;
    try {
      await useRpc().course.delete({ id: courseId, expectedVersion: course.value.liveVersion });
      toast.add({ title: "Course deleted" });
      const leave = async () => navigateTo("/author");
      await (leaveGuard ? leaveGuard.withoutPrompt(leave) : leave());
    } catch (error) {
      deleteOpen.value = false;
      await afterRefusal(error);
    } finally {
      deleting.value = false;
    }
  }

  return {
    archiving: shallowReadonly(archiving),
    deleting: shallowReadonly(deleting),
    deleteOpen,
    cannotDelete,
    archive,
    restore,
    deleteCourse,
  };
}
