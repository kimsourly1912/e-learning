import * as v from "valibot";
import { formatUserCode, userCodeSchema } from "#shared/device-grants";
import type { CourseSummaryView, CourseView } from "#shared/contracts/course";
import type { DeviceGrantView } from "#shared/contracts/device-grant";
import { accountLinksOf, requestMeSummary, useMeSummary } from "~/features/me";
import { useConfirm } from "~/utils/confirm";
import { rpcErrorCode, useRpc } from "~/utils/rpc";
import { CODE_GONE_MESSAGE, COURSE_CHANGED_MESSAGE, COURSE_GONE_MESSAGE, failureMessage, lossText } from "~/features/device-grants/utils/messages";

// The Allow page's state (M26, decision 0066). Loading the page only looks the code up: nothing is allowed or denied
// without a press. The server decides who may decide, which courses are theirs and whether the version still holds.

/** The choice that saves a new draft, and the default. */
export const NEW_DRAFT = "new";

export type ApprovalStep = "enter" | "loading" | "choose" | "allowed" | "denied" | "notAuthor";

export function useApproval() {
  const rpc = useRpc();
  const route = useRoute();
  const router = useRouter();
  const askConfirm = useConfirm();
  const { me, pending: accountPending } = useMeSummary();

  const step = ref<ApprovalStep>("enter");
  const form = reactive({ userCode: typeof route.query.code === "string" ? route.query.code : "" });
  const grant = ref<DeviceGrantView | null>(null);
  const notice = ref<string | null>(null);
  const busy = ref<"allow" | "deny" | null>(null);

  const courses = ref<CourseSummaryView[]>([]);
  const coursesFailed = ref(false);
  const choice = ref(NEW_DRAFT);
  /** The chosen course as course.get answers: its `version` is the one approve needs (course.list's is the live one). */
  const course = ref<CourseView | null>(null);
  const courseLoading = ref(false);
  let courseRequest = 0;

  /** Signed out or not an author: true, and the page has moved on. */
  async function leftFor(code: string) {
    if (code === "UNAUTHENTICATED") {
      await navigateTo({ path: "/sign-in", query: { returnTo: router.currentRoute.value.fullPath } });
      return true;
    }
    if (code === "FORBIDDEN") {
      step.value = "notAuthor";
      void requestMeSummary();
      return true;
    }
    return false;
  }

  function askForAnotherCode() {
    grant.value = null;
    notice.value = CODE_GONE_MESSAGE;
    step.value = "enter";
  }

  async function lookup(userCode: string) {
    step.value = "loading";
    notice.value = null;
    try {
      grant.value = await rpc.deviceGrant.lookup({ userCode });
      step.value = "choose";
      void loadCourses();
    } catch (error) {
      const code = rpcErrorCode(error);
      if (await leftFor(code)) return;
      if (code === "DEVICE_CODE_NOT_FOUND") return askForAnotherCode();
      notice.value = failureMessage(code);
      step.value = "enter";
    }
  }

  /** A typed code goes into the address first, so signing in again comes back to it. */
  async function submitCode(userCode: string) {
    if (step.value === "loading") return;
    step.value = "loading";
    await router.replace({ query: { code: formatUserCode(userCode) } });
    await lookup(userCode);
  }

  async function loadCourses() {
    coursesFailed.value = false;
    try {
      // An archived course takes no save (decision 0086).
      courses.value = (await rpc.course.list()).filter((item) => !item.archived);
    } catch (error) {
      if (await leftFor(rpcErrorCode(error))) return;
      coursesFailed.value = true;
    }
  }

  async function loadCourse(id: string) {
    const request = ++courseRequest;
    course.value = null;
    courseLoading.value = true;
    try {
      const view = await rpc.course.get({ id });
      // A later choice wins: an older answer must not set the version of another course.
      if (request === courseRequest) course.value = view;
    } catch (error) {
      if (request !== courseRequest) return;
      const code = rpcErrorCode(error);
      if (await leftFor(code)) return;
      if (code === "COURSE_NOT_FOUND") await forgetCourse();
      else notice.value = failureMessage(code);
    } finally {
      if (request === courseRequest) courseLoading.value = false;
    }
  }

  /** The author's retry. Not part of loadCourse, which must keep the "course changed" notice after a 409. */
  function loadCourseAgain() {
    notice.value = null;
    return loadCourse(choice.value);
  }

  async function forgetCourse() {
    choice.value = NEW_DRAFT;
    course.value = null;
    notice.value = COURSE_GONE_MESSAGE;
    await loadCourses();
  }

  function choose(value: string) {
    choice.value = value;
    notice.value = null;
    if (value === NEW_DRAFT) {
      courseRequest += 1;
      course.value = null;
      courseLoading.value = false;
    } else void loadCourse(value);
  }

  /** The code is used up: keep it out of the address, so a reload doesn't show an error. */
  async function finish(next: "allowed" | "denied") {
    step.value = next;
    notice.value = null;
    await router.replace({ query: {} });
  }

  async function failed(error: unknown) {
    const code = rpcErrorCode(error);
    if (await leftFor(code)) return;
    if (code === "DEVICE_CODE_NOT_FOUND") return askForAnotherCode();
    if (code === "COURSE_NOT_FOUND" || code === "COURSE_ARCHIVED") return forgetCourse();
    if (code === "VERSION_CONFLICT") {
      // Never retried here: the author looks at the course again and presses Allow again.
      notice.value = COURSE_CHANGED_MESSAGE;
      return loadCourse(choice.value);
    }
    notice.value = failureMessage(code);
  }

  function confirmReplace(target: CourseView) {
    const title = courses.value.find((item) => item.id === target.id)?.title ?? target.title;
    // A live course with no open update loses nothing: don't say "replace".
    const replaces = target.status === "draft" || target.update !== null;
    return askConfirm({
      title: replaces ? `Replace "${title}"?` : `Save into "${title}"?`,
      description: lossText(target),
      confirmLabel: replaces ? "Allow and replace" : "Allow",
      icon: "i-lucide-check",
    });
  }

  async function allow() {
    const userCode = grant.value?.userCode;
    const chosen = choice.value === NEW_DRAFT ? NEW_DRAFT : course.value;
    if (busy.value || !userCode || !chosen) return;
    // Set before the question, so a second press can't open a second one or send a second call.
    busy.value = "allow";
    notice.value = null;
    try {
      if (chosen !== NEW_DRAFT && !(await confirmReplace(chosen))) return;
      const target = chosen === NEW_DRAFT ? NEW_DRAFT : { courseId: chosen.id, expectedVersion: chosen.version };
      await rpc.deviceGrant.approve({ userCode, target });
      await finish("allowed");
    } catch (error) {
      await failed(error);
    } finally {
      busy.value = null;
    }
  }

  async function deny() {
    const userCode = grant.value?.userCode;
    if (busy.value || !userCode) return;
    busy.value = "deny";
    notice.value = null;
    try {
      await rpc.deviceGrant.deny({ userCode });
      await finish("denied");
    } catch (error) {
      await failed(error);
    } finally {
      busy.value = null;
    }
  }

  onMounted(() => {
    const typed = v.safeParse(userCodeSchema, form.userCode);
    if (typed.success) void lookup(typed.output);
  });

  return {
    accountPending,
    allow,
    busy,
    canApply: computed(() => accountLinksOf(me.value ?? undefined).canApply),
    choice,
    choose,
    course,
    courseLoading,
    courses,
    coursesFailed,
    deny,
    form,
    grant,
    loadCourseAgain,
    loadCourses,
    notice,
    step,
    submitCode,
  };
}
