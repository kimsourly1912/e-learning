import type { CategoryView } from "#shared/contracts/category";
import type { CourseView } from "#shared/contracts/course";
import { useAuthorErrors } from "~/features/authoring/composables/useAuthorErrors";
import { courseToDetails, detailsToRequest } from "~/features/authoring/schemas/course-details";
import type { CourseDetails, CourseDetailsState } from "~/features/authoring/schemas/course-details";
import { useAuthorDraft, useAuthorLeaveGuard } from "~/utils/author-leave";
import { rpcErrorCode, useRpc } from "~/utils/rpc";

export type CourseEditor = ReturnType<typeof useCourseEditor>;

/**
 * The course an author edits, its details form and the version that form was filled from. They are one unit on purpose:
 * `applyCourse` decides whether the form may take a new version, and two owners of that rule would let an old save
 * overwrite newer work. So only this file writes to them (the form's text is the author's), and everything else changes
 * the course through the functions returned here.
 *
 * The form remembers the course version it was filled from and sends it as expectedVersion. A save from an older tab
 * gets 409: the page shows the latest course but keeps the author's unsaved edits in the form until they choose to load
 * the latest version, so nothing typed is thrown away.
 *
 * While a course has an open update (M23), `course.version` is the update's version: it moves with every change inside
 * the update, as a draft's does with every outline change (decision 0072), so each answer's version is taken before the
 * next course-level save.
 */
export function useCourseEditor(courseId: string) {
  const { report, messageFor } = useAuthorErrors();
  const toast = useToast();
  const leaveGuard = useAuthorLeaveGuard();

  const course = ref<CourseView | null>(null);
  const categories = ref<CategoryView[]>([]);
  /** Why this course can't be shown at all (not yours, or gone). */
  const blocked = ref<string | null>(null);
  const saving = ref(false);
  const form = reactive<CourseDetailsState>({ title: "", summary: "", description: "", categoryId: "", examQuestionsPerTry: 20 });
  /** The course version the details form was filled from. */
  const formVersion = ref(0);
  const formSnapshot = ref("");
  /** True after a 409 while the form still holds edits made on an older version. */
  const conflict = ref(false);
  const dirty = computed(() => !!formSnapshot.value && JSON.stringify(form) !== formSnapshot.value);
  useAuthorDraft(() => dirty.value);
  /** Unsaved edits anywhere on the page: the details form, or the outline's own small forms. */
  const hasUnsavedChanges = computed(() => leaveGuard?.hasUnsavedChanges.value ?? dirty.value);

  function fillForm(view: CourseView) {
    Object.assign(form, courseToDetails(view));
    formVersion.value = view.version;
    formSnapshot.value = JSON.stringify(form);
  }

  /** Shows this course and fills the form from it, whatever was typed. It leaves `conflict` alone: each caller decides. */
  function showCourse(view: CourseView) {
    course.value = view;
    fillForm(view);
  }

  interface ApplyCourseOptions {
    next: CourseView;
    ownVersionBump: boolean;
  }

  /**
   * Takes a fresh course from any change. If the change was guarded by the version this tab held (a reorder or a
   * cover), the new version came from this tab, so the details form may adopt it. Otherwise an untouched form is
   * refilled, and an edited one keeps its version so a stale save still gets 409.
   */
  function applyCourse(options: ApplyCourseOptions) {
    const { next, ownVersionBump } = options;
    const previous = course.value;
    if (ownVersionBump && previous && formVersion.value === previous.version) formVersion.value = next.version;
    else if (!dirty.value) fillForm(next);
    course.value = next;
  }

  async function load() {
    try {
      const [view, list] = await Promise.all([useRpc().course.get({ id: courseId }), useRpc().category.list()]);
      categories.value = list;
      showCourse(view);
    } catch (error) {
      const code = rpcErrorCode(error);
      if (code === "FORBIDDEN" || code === "COURSE_NOT_FOUND") blocked.value = messageFor(error);
      else await report(error);
    }
  }

  /** Shows the course as the server has it now and drops what was typed (an update was discarded or just started). */
  async function reloadCourse() {
    try {
      showCourse(await useRpc().course.get({ id: courseId }));
      conflict.value = false;
    } catch (error) {
      await report(error);
    }
  }

  /** After a 409: show the latest course, and keep unsaved edits in the form (they are only dropped on request). */
  async function showLatestAfterConflict() {
    try {
      applyCourse({ next: await useRpc().course.get({ id: courseId }), ownVersionBump: false });
      conflict.value = dirty.value;
    } catch (error) {
      await report(error);
    }
  }

  /** The author chose to drop their edits and continue from the latest version. */
  function loadLatest() {
    if (course.value) fillForm(course.value);
    conflict.value = false;
  }

  async function saveDetails(details: CourseDetails) {
    saving.value = true;
    try {
      const view = await useRpc().course.update({
        id: courseId,
        expectedVersion: formVersion.value,
        ...detailsToRequest(details),
      });
      showCourse(view);
      conflict.value = false;
      toast.add({ title: "Course saved" });
    } catch (error) {
      const code = await report(error);
      if (code === "VERSION_CONFLICT") await showLatestAfterConflict();
    } finally {
      saving.value = false;
    }
  }

  return {
    courseId,
    course: shallowReadonly(course),
    categories: shallowReadonly(categories),
    blocked: shallowReadonly(blocked),
    saving: shallowReadonly(saving),
    conflict: shallowReadonly(conflict),
    form,
    dirty,
    hasUnsavedChanges,
    load,
    reloadCourse,
    showCourse,
    applyCourse,
    showLatestAfterConflict,
    loadLatest,
    saveDetails,
  };
}
