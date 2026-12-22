import type { CategoryView } from "#shared/contracts/category";
import type { CourseView } from "#shared/contracts/course";
import { useAuthorErrors } from "~/features/authoring/composables/useAuthorErrors";
import { courseToDetails, detailsToRequest } from "~/features/authoring/schemas/course-details";
import type { CourseDetails, CourseDetailsState } from "~/features/authoring/schemas/course-details";
import { useAuthorDraft, useAuthorLeaveGuard } from "~/utils/author-leave";
import { rpcErrorCode, useRpc } from "~/utils/rpc";

export type CourseEditor = ReturnType<typeof useCourseEditor>;

/** The changes that send the version this page holds and save on their own press. */
type CourseChange = "save" | "upload" | "remove" | "exam";

/** The toast for a change that has to wait: "Wait for the save to finish, then choose the cover again." */
const RUNNING: Record<CourseChange, string> = { save: "save", upload: "cover", remove: "cover", exam: "exam switch" };
const NEXT: Record<CourseChange, string> = {
  save: "save",
  upload: "choose the cover again",
  remove: "remove the cover",
  exam: "switch the exam",
};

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
 * the update, as a draft's does with every outline change (decision 0072), so the form takes the version of each answer
 * to this tab's own changes, unless that answer holds details another tab saved.
 */
export function useCourseEditor(courseId: string) {
  const { report, messageFor } = useAuthorErrors();
  const toast = useToast();
  const leaveGuard = useAuthorLeaveGuard();

  const course = ref<CourseView | null>(null);
  const categories = ref<CategoryView[]>([]);
  /** Why this course can't be shown at all (not yours, or gone). */
  const blocked = ref<string | null>(null);
  /**
   * The change on its way. Only one runs at a time: each sends the version this page holds, so a second one would get a
   * 409 for the page's own change.
   */
  const changing = ref<CourseChange | null>(null);
  const busy = computed(() => changing.value !== null);
  const saving = computed(() => changing.value === "save");
  const form = reactive<CourseDetailsState>({ title: "", summary: "", description: "", categoryId: "", examQuestionsPerTry: 20 });
  /** The course version the details form was filled from. */
  const formVersion = ref(0);
  const formSnapshot = ref("");
  /** True while the form holds edits made on an older version: after a 409, or once an answer shows newer details. */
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

  /** Shows this course and fills the form from it, whatever was typed, so there is no conflict left. */
  function showCourse(view: CourseView) {
    course.value = view;
    fillForm(view);
    conflict.value = false;
  }

  interface ApplyCourseOptions {
    next: CourseView;
    ownVersionBump: boolean;
  }

  /**
   * Takes a fresh course from any change. After this tab's own change (`ownVersionBump`) the form may take the new
   * version, but only if the details in the answer are the ones it was filled from. Not every change is guarded by the
   * version this tab held (adding a section sends none, Unpublish sends the live course's), so the answer can hold
   * details another tab saved, and a save with its version would overwrite them with no 409. Otherwise an untouched form
   * is refilled, and an edited one keeps its text and its old version, so its save still gets 409.
   */
  function applyCourse(options: ApplyCourseOptions) {
    const { next, ownVersionBump } = options;
    const previous = course.value;
    const sameDetails = JSON.stringify(courseToDetails(next)) === formSnapshot.value;
    if (ownVersionBump && sameDetails && previous && formVersion.value === previous.version) formVersion.value = next.version;
    else if (!dirty.value) fillForm(next);
    else if (!sameDetails) conflict.value = true;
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

  /** Whether this change may start now. If not, a toast says what to wait for. */
  function canChange(next: CourseChange) {
    if (!changing.value) return true;
    toast.add({ title: `Wait for the ${RUNNING[changing.value]} to finish, then ${NEXT[next]}.` });
    return false;
  }

  interface RunChangeOptions {
    change: CourseChange;
    run: () => Promise<void>;
  }

  /** Runs one change of the course, or nothing while another is on its way. `run` handles its own errors. */
  async function runChange(options: RunChangeOptions) {
    const { change, run } = options;
    if (!canChange(change)) return;
    changing.value = change;
    try {
      await run();
    } finally {
      changing.value = null;
    }
  }

  async function sendDetails(details: CourseDetails) {
    try {
      const view = await useRpc().course.update({
        id: courseId,
        expectedVersion: formVersion.value,
        ...detailsToRequest(details),
      });
      showCourse(view);
      toast.add({ title: "Course saved" });
    } catch (error) {
      const code = await report(error);
      if (code === "VERSION_CONFLICT") await showLatestAfterConflict();
    }
  }

  function saveDetails(details: CourseDetails) {
    return runChange({ change: "save", run: () => sendDetails(details) });
  }

  return {
    courseId,
    course: shallowReadonly(course),
    categories: shallowReadonly(categories),
    blocked: shallowReadonly(blocked),
    changing: shallowReadonly(changing),
    busy,
    saving,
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
    canChange,
    runChange,
    saveDetails,
  };
}
