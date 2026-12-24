import type { ComputedRef, InjectionKey } from "vue";
import { useConfirm } from "~/utils/confirm";

type IsDirty = () => boolean;

interface AuthorLeaveGuard {
  register: (isDirty: IsDirty) => () => void;
  hasUnsavedChanges: ComputedRef<boolean>;
  confirmLeave: () => Promise<boolean>;
  withoutPrompt: <T>(navigate: () => Promise<T>) => Promise<T>;
  followDocumentLink: (event: MouseEvent) => Promise<void>;
  discard: () => void;
}

const key: InjectionKey<AuthorLeaveGuard> = Symbol("author-leave-guard");

export function useConfirmDiscard() {
  const ask = useConfirm();
  return () => ask({
    title: "Discard unsaved changes?",
    description: "The changes you made will be lost.",
    confirmLabel: "Discard changes",
    cancelLabel: "Keep editing",
    icon: "i-lucide-file-x",
  });
}

export function provideAuthorLeaveGuard() {
  const drafts = shallowReactive(new Set<IsDirty>());
  const router = useRouter();
  const ask = useConfirmDiscard();
  const dirty = computed(() => [...drafts].some((isDirty) => isDirty()));
  let pending: Promise<boolean> | undefined;
  let allowedNavigations = 0;
  let leavingDocument = false;

  async function confirmLeave() {
    if (!dirty.value || allowedNavigations > 0) return true;
    pending ??= ask().finally(() => { pending = undefined; });
    return pending;
  }

  if (import.meta.client) {
    const unregister = router.beforeEach((to, from) => to.path === from.path || confirmLeave());
    onScopeDispose(unregister);

    function beforeUnload(event: BeforeUnloadEvent) {
      if (leavingDocument) return;
      event.preventDefault();
      event.returnValue = true;
    }

    watchEffect((onCleanup) => {
      if (!dirty.value) return;
      window.addEventListener("beforeunload", beforeUnload);
      onCleanup(() => window.removeEventListener("beforeunload", beforeUnload));
    }, { flush: "sync" });
  }

  const guard: AuthorLeaveGuard = {
    hasUnsavedChanges: dirty,
    register(isDirty) {
      drafts.add(isDirty);
      return () => drafts.delete(isDirty);
    },
    confirmLeave,
    // For a move the author already agreed to lose their edits for, which may load a new document (ads on): the
    // browser's own leave question listens past `withoutPrompt`, so the drafts have to go.
    discard: () => drafts.clear(),
    async withoutPrompt(navigate) {
      ++allowedNavigations;
      try {
        return await navigate();
      } finally {
        --allowedNavigations;
      }
    },
    async followDocumentLink(event) {
      if (!dirty.value || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      if (!(event.currentTarget instanceof HTMLAnchorElement)) return;
      const { href } = event.currentTarget;
      event.preventDefault();
      if (!await confirmLeave() || leavingDocument) return;
      leavingDocument = true;
      window.setTimeout(() => { leavingDocument = false; }, 1000);
      window.location.assign(href);
    },
  };
  provide(key, guard);
}

export function useAuthorLeaveGuard() {
  return inject(key, undefined);
}

export function useAuthorDraft(isDirty: IsDirty) {
  const unregister = useAuthorLeaveGuard()?.register(isDirty);
  if (unregister) onScopeDispose(unregister);
}
