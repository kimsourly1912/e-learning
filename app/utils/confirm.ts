import ConfirmDialog from "~/components/ConfirmDialog.vue";

export interface ConfirmOptions {
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  icon?: string;
  danger?: boolean;
}

/**
 * Asks in a modal before an action that removes or hides something. Resolves true only when the action button was
 * pressed: Cancel, Escape and a click outside all resolve false.
 */
export function useConfirm() {
  const overlay = useOverlay();
  return async (options: ConfirmOptions) => {
    const dialog = overlay.create(ConfirmDialog, { destroyOnClose: true });
    return (await dialog.open(options).result) === true;
  };
}
