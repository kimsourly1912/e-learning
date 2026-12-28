import type { CourseUpdateInfo } from "#shared/contracts/course";
import { useRpc } from "~/utils/rpc";

/**
 * Whether a course's content can be edited on this page (M23). A draft always can; a course that has left draft only
 * while it has an open update, and an archived one never, otherwise every save would be refused with UPDATE_NOT_STARTED. The server decides:
 * this only keeps the editor from opening on a course the author can't change yet.
 */
export function useCourseUpdateGate(courseId: string) {
  const status = ref<"draft" | "published" | "unpublished" | null>(null);
  const update = ref<CourseUpdateInfo | null>(null);
  /** True once the course was read, whether it worked or not (the page reports its own errors). */
  const settled = ref(false);
  /** Archived (decision 0086): read-only until it is restored on the course page, with or without an update. */
  const archived = ref(false);
  const needsUpdate = computed(() => status.value !== null && (archived.value || (status.value !== "draft" && !update.value)));

  async function load() {
    try {
      const view = await useRpc().course.get({ id: courseId });
      status.value = view.status;
      update.value = view.update;
      archived.value = !!view.archivedAt;
    } catch {
      // Unknown: the page's own load reports the error, and the server refuses a save it shouldn't take.
    } finally {
      settled.value = true;
    }
  }

  return { status, archived, settled, needsUpdate, load };
}
