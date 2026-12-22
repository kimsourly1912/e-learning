import { Extension } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin } from "@tiptap/pm/state";
import type { Transaction } from "@tiptap/pm/state";
import { nextTick } from "vue";
import type { InjectionKey, Ref } from "vue";
import type { PhotoSearchInput, PhotoSearchView } from "#shared/contracts/lesson";

// Adding pictures (decision 0061). A picture starts as a box in the text (`imageUpload`), which keeps its place while
// the file is sent and becomes the image when it is stored. The box is only the editor's: a save leaves it out
// (normalize-document.ts). What happens to it is kept here by its id, not in the document, so it isn't part of undo.

/** What a picture starts with: its description, and a found photo's credit (the image's title). */
export interface ImageDetails {
  alt: string;
  title: string | null;
}
/** What a picture comes from: a file of the author's, or a link the server copies it from (`photo`: a found photo). */
export type ImageSource = File | { url: string; photo?: { alt: string; title: string } };
export type Photo = PhotoSearchView["photos"][number];
export type SearchPhotos = (input: PhotoSearchInput) => Promise<({ ok: true } & PhotoSearchView) | { ok: false; message: string }>;
/** `retry`: the same picture could work next time (a lost connection), so the author may try it again. */
export type ImageUploadResult = { ok: true; src: string } | { ok: false; message: string; retry: boolean };
/** What the card says about a picture that couldn't be added. */
export interface ImageProblem {
  name: string;
  message: string;
  retry: boolean;
}
/** Stores a picture for this lesson. Never throws: a refusal comes back with its reason. */
export type UploadImage = (source: ImageSource) => Promise<ImageUploadResult>;

/** The finished picture, null when the author cancelled, or why a picture of the lesson couldn't be opened. */
export type EditedPicture = File | { message: string } | null;
/**
 * Opens the picture editor on a chosen file or on a picture of the lesson (decision 0076). `replacing`: it takes a
 * picture's place. `returnTo`: what gets the focus back, when that isn't what has it now.
 */
export type EditPicture = (picture: File | { src: string }, settings?: { replacing?: boolean; returnTo?: HTMLElement }) => Promise<EditedPicture>;
/** What the author chose. `byButton`: with the Upload button, the only way that opens the picture editor. */
export interface Choice {
  sources: ImageSource[];
  byButton?: boolean;
}

export type ImageUploadState =
  | { status: "uploading"; name: string }
  | (ImageProblem & { status: "failed"; source: ImageSource });

export interface ImageUploads {
  upload: UploadImage;
  edit?: EditPicture;
  searchPhotos?: SearchPhotos;
  states: ReadonlyMap<string, ImageUploadState>;
  /** The box that takes the focus as soon as it is drawn (the one the author just asked for). */
  openId: Ref<string | null>;
  /** Fills the box with the first source; the others get boxes of their own under it. */
  fill: (options: { id: string; sources: readonly ImageSource[] }) => void;
}

/** The description of a picture that says nothing about itself. */
export const DEFAULT_ALT = "Image";

export const IMAGE_UPLOADS: InjectionKey<ImageUploads> = Symbol("image-uploads");

export function sourceName(source: ImageSource) {
  if (source instanceof File) return source.name;
  return source.photo ? source.photo.title : source.url;
}

export function photoSource(photo: Photo): ImageSource {
  return { url: photo.src, photo: { alt: photo.alt, title: `Photo by ${photo.photographer} on Pexels` } };
}

/** A file's name as words ("sales-chart_2.png": "sales chart 2"), without what Markdown would read. */
function wordsOfName(name: string) {
  return name.replace(/\.[a-z0-9]{1,5}$/i, "").replace(/[^\p{L}\p{M}\p{N}.,'’&()]+/gu, " ").trim().slice(0, 100).trim();
}

function linkFileName(url: string) {
  try {
    return decodeURIComponent(new URL(url).pathname.split("/").at(-1) ?? "");
  } catch {
    return "";
  }
}

/**
 * The picture's first description: a photo's own, else its file's name. The author is never asked for one
 * (decision 0063).
 */
export function sourceDetails(source: ImageSource): ImageDetails {
  if (source instanceof File) return { alt: wordsOfName(source.name) || DEFAULT_ALT, title: null };
  if (source.photo) return { alt: source.photo.alt || "Photo", title: source.photo.title };
  return { alt: wordsOfName(linkFileName(source.url)) || DEFAULT_ALT, title: null };
}

/**
 * Names the popover around an element, for screen readers. A popover is named after its button by id, but Vue starts
 * its ids over in every node view, so with two pictures the name would come from the other one's button.
 */
export async function namePopover(options: { content: unknown; name: string }) {
  const { content, name } = options;
  // The content is handed over before the popover around it has its attributes.
  await nextTick();
  const dialog = content instanceof HTMLElement ? content.closest("[role=dialog]") : null;
  dialog?.removeAttribute("aria-labelledby");
  dialog?.setAttribute("aria-label", name);
}

/** Puts one box per id at the position: in place of an empty line, else after the block (a table, a task) around it. */
export function insertImageBoxes(options: { tr: Transaction; pos: number; ids: readonly string[] }) {
  const { tr, pos, ids } = options;
  const type = tr.doc.type.schema.nodes.imageUpload!;
  const boxes = ids.map((id) => type.create({ id }));
  const $pos = tr.doc.resolve(pos);
  for (let depth = $pos.depth; depth > 0; depth -= 1) {
    const node = $pos.node(depth);
    const parent = $pos.node(depth - 1);
    const index = $pos.index(depth - 1);
    // A task holds one line of text (tiptap-to-comark.ts), so its picture goes after the list.
    if (parent.type.name === "listItem" && parent.attrs.checked !== null) continue;
    if (node.type.name === "paragraph" && node.content.size === 0 && parent.canReplaceWith(index, index + 1, type)) {
      tr.replaceWith($pos.before(depth), $pos.after(depth), boxes);
      return;
    }
    if (parent.canReplaceWith(index + 1, index + 1, type)) {
      tr.insert($pos.after(depth), boxes);
      return;
    }
  }
  tr.insert(pos, boxes);
}

/** Every box with this id (a duplicated box shares it), last first, so changing one doesn't move the next. */
export function imageBoxes(options: { doc: ProseMirrorNode; id: string }) {
  const { doc, id } = options;
  const found: { from: number; to: number }[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name === "imageUpload" && node.attrs.id === id) found.unshift({ from: pos, to: pos + node.nodeSize });
  });
  return found;
}

/** The picture is stored: it takes its box's place. Does nothing when the author deleted the box meanwhile. */
export function finishImageBox(options: { tr: Transaction; id: string; src: string; details: ImageDetails }) {
  const { tr, id, src, details } = options;
  const { paragraph, image } = tr.doc.type.schema.nodes;
  for (const { from, to } of imageBoxes({ doc: tr.doc, id })) {
    tr.replaceWith(from, to, paragraph!.create(null, image!.create({ src, ...details })));
  }
}

/** The files of a drag from outside the page (a drag inside the editor moves blocks). */
export function hasFiles(event: DragEvent) {
  return event.dataTransfer?.types.includes("Files") === true;
}

/** Pasted pictures and files dropped on the text. A paste that has text too (from a spreadsheet) stays a text paste. */
export function imageFiles(options: { onFiles: (options: { files: File[]; pos: number }) => void }) {
  const { onFiles } = options;
  return Extension.create({
    name: "imageFiles",
    addProseMirrorPlugins() {
      return [
        new Plugin({
          props: {
            handlePaste(view, event) {
              const files = [...(event.clipboardData?.files ?? [])].filter((file) => file.type.startsWith("image/"));
              if (files.length === 0 || (event.clipboardData?.getData("text/plain") ?? "").trim() !== "") return false;
              onFiles({ files, pos: view.state.selection.from });
              return true;
            },
            handleDrop(view, event, _slice, moved) {
              const files = [...(event.dataTransfer?.files ?? [])];
              if (moved || view.dragging || files.length === 0) return false;
              const pos = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos ?? view.state.selection.from;
              onFiles({ files, pos });
              return true;
            },
          },
        }),
      ];
    },
  });
}
