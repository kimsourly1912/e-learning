import { Selection } from "@tiptap/pm/state";
import type { Transaction } from "@tiptap/pm/state";

/** Puts the cursor just after a block that ends at `end`, on a new empty line when nothing follows it. */
export function cursorAfter(options: { tr: Transaction; end: number }) {
  const { tr, end } = options;
  if (!tr.doc.resolve(end).nodeAfter) tr.insert(end, tr.doc.type.schema.nodes.paragraph!.create());
  tr.setSelection(Selection.near(tr.doc.resolve(end), 1));
}
