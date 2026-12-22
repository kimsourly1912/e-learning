import { IMAGE_MIME_TYPES, lessonImageFileSchema } from "#shared/courses";
import type { EditPicture, EditedPicture, ImageSource, ImageUploadResult } from "~/features/documents/editor";
import { useAuthorErrors } from "~/features/authoring/composables/useAuthorErrors";
import { uploadProblem } from "~/features/authoring/utils/messages";
import { LESSON_PICTURE, redrawImage } from "~/features/authoring/utils/shrink-image";
import { rpcErrorCode, useRpc } from "~/utils/rpc";

// A lesson's pictures on their way to the server (decisions 0061, 0076): from a file, a link or a picture already in the
// lesson, through the picture editor or straight. Whatever the way, only a picture drawn here is ever sent.

/** Refusals of the picture itself: sending the same one again can't work. */
const WRONG_PICTURE = new Set(["PAYLOAD_TOO_LARGE", "VALIDATION_FAILED", "IMAGE_TOO_MANY_PIXELS", "IMAGE_LINK_NOT_ALLOWED", "IMAGE_LINK_TOO_LARGE", "IMAGE_LINK_NOT_IMAGE"]);
const UNREADABLE = "This picture can't be opened. It may be damaged: choose another one.";
const NOT_PREPARED = "The picture at this link couldn't be prepared for the lesson. Check your connection and try again.";
const NOT_LOADED = "The picture couldn't be loaded. Check your connection and try again.";

function isImage(file: File) {
  return IMAGE_MIME_TYPES.some((type) => type === file.type);
}

/** A picture of this site as a file, or null when it can't be had. */
async function storedPicture(src: string) {
  try {
    const response = await fetch(src);
    if (!response.ok) return null;
    const blob = await response.blob();
    const file = new File([blob], src.split("/").pop() ?? "picture", { type: blob.type });
    return isImage(file) ? file : null;
  } catch {
    return null;
  }
}

export function useLessonPictures(options: { lessonId: MaybeRefOrGetter<string> }) {
  const { lessonId } = options;
  const { messageFor, report } = useAuthorErrors();

  /** The files drawn here. Every other file is drawn again before it is sent, so a missed call can't send an original. */
  const drawn = new WeakSet<File>();

  /** What the one picture editor shows. */
  const editor = reactive<{ open: boolean; file: File | null; saveLabel: string }>({ open: false, file: null, saveLabel: "" });
  let answer: ((file: File | null) => void) | null = null;
  let returnTo: HTMLElement | null = null;
  let left = false;

  function settle(file: File | null) {
    editor.open = false;
    answer?.(file);
    answer = null;
  }

  function done(file: File) {
    drawn.add(file);
    settle(file);
  }

  function cancel() {
    settle(null);
  }

  /** The dialog is gone: the focus goes back to what opened it, when that is still on the page. */
  function closed() {
    if (returnTo?.isConnected) returnTo.focus();
    returnTo = null;
  }

  onScopeDispose(() => {
    left = true;
    cancel();
  });

  /** Opens the editor on a chosen file, or on a picture of the lesson. A file of another type isn't opened. */
  const edit: EditPicture = async (picture, settings = {}): Promise<EditedPicture> => {
    if (answer || left) return null;
    const file = picture instanceof File ? picture : await storedPicture(picture.src);
    if (answer || left) return null;
    if (!file) return { message: NOT_LOADED };
    // Sent as it is, it is refused by its type, where the picture was going to be.
    if (!isImage(file)) return file;
    returnTo = settings.returnTo ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    editor.file = file;
    editor.saveLabel = settings.replacing || !(picture instanceof File) ? "Save picture" : "Add picture";
    editor.open = true;
    return new Promise((resolve) => {
      answer = resolve;
    });
  };

  /** The file as it can be sent, or why it can't: the type is checked first, then it is drawn again. */
  async function readyFile(file: File) {
    if (drawn.has(file)) return { file };
    if (!isImage(file)) return { problem: uploadProblem({ schema: lessonImageFileSchema, file }) ?? UNREADABLE };
    const made = await redrawImage({ file, ...LESSON_PICTURE });
    if (!made) return { problem: UNREADABLE };
    drawn.add(made);
    return { file: made };
  }

  /** Stores a picture. A refusal's reason goes back to the editor, which shows it where the picture was going to be. */
  async function uploadImage(source: ImageSource): Promise<ImageUploadResult> {
    const id = toValue(lessonId);
    try {
      let picked: File;
      if (source instanceof File) picked = source;
      else {
        // The server copies the link's picture as it is (and sweeps the copy, which no lesson names, after 7 days). That
        // copy is made small here like any file, and only the new picture is used.
        const { src } = await useRpc().lesson.addImageFromLink({ id, url: source.url });
        const copy = await storedPicture(src);
        if (!copy) return { ok: false, message: NOT_PREPARED, retry: true };
        picked = copy;
      }
      const { file, problem } = await readyFile(picked);
      if (!file) return { ok: false, message: problem, retry: false };
      return { ok: true, src: (await useRpc().lesson.uploadImage({ id, file })).src };
    } catch (error) {
      // A signed-out author is sent to sign in.
      const code = rpcErrorCode(error);
      if (code === "UNAUTHENTICATED") await report(error);
      // The code's own message is for every upload, PDFs too.
      if (code === "FILE_TYPE_NOT_ALLOWED") return { ok: false, message: "This file isn't a picture we can read. Choose a PNG, JPEG or WebP image.", retry: false };
      return { ok: false, message: messageFor(error), retry: !WRONG_PICTURE.has(code) };
    }
  }

  return { uploadImage, edit, editor, done, cancel, closed };
}
