import { Extension } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import type { Selection } from "@tiptap/pm/state";
import { Plugin } from "@tiptap/pm/state";
import { parseVideoLink } from "#shared/courses";
import { cursorAfter } from "./cursor-after";

// A YouTube or Vimeo address pasted alone on an empty line becomes a video block (M25, decision 0065). Anywhere else it
// pastes as a link, as any address does. The address goes in first and the block takes its place in an undo step of its
// own, so undo gives back the pasted text.

/** One web address and nothing else: `parseVideoLink` also takes a bare id, and an 11-letter word looks like one. */
const ONE_ADDRESS = /^https?:\/\/\S+$/i;

export function pastedVideo(text: string) {
  const address = text.trim();
  return ONE_ADDRESS.test(address) ? parseVideoLink(address) : null;
}

/** The cursor is on an empty top-level line. */
function onEmptyLine(selection: Selection) {
  const { $from, empty } = selection;
  return empty && $from.depth === 1 && $from.parent.type.name === "paragraph" && $from.parent.content.size === 0;
}

export const PasteVideoExtension = Extension.create({
  name: "pasteVideo",
  // Before the other paste rules: they never want an address alone on an empty line.
  priority: 1000,
  addProseMirrorPlugins() {
    return [
      new Plugin({
        props: {
          handlePaste(view, event) {
            const text = event.clipboardData?.getData("text/plain") ?? "";
            const video = pastedVideo(text);
            if (!video || !onEmptyLine(view.state.selection)) return false;
            const start = view.state.selection.$from.before(1);
            // Pasted as any text is, without this event's clipboard, so no paste rule of ours reads it again.
            view.pasteText(text.trim());

            const { tr } = view.state;
            const line = tr.doc.nodeAt(start)!;
            const block = tr.doc.type.schema.nodes.videoEmbed!.create({ provider: video.source, id: video.ref });
            closeHistory(tr).replaceWith(start, start + line.nodeSize, block);
            cursorAfter({ tr, end: start + block.nodeSize });
            view.dispatch(tr.scrollIntoView());
            return true;
          },
        },
      }),
    ];
  },
});
