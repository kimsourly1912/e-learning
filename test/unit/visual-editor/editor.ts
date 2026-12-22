import { Editor } from "@tiptap/core";
import type { AnyExtension, JSONContent } from "@tiptap/core";
import { documentExtensions } from "../../../app/features/documents/editor/index.ts";
import { editorCoreExtensions } from "../../../app/features/documents/editor/extensions.ts";

/** A real editor over the lesson schema, without Vue. The file that uses it needs `@vitest-environment happy-dom`. */
export function testEditor(options: { content: JSONContent; extensions?: AnyExtension[] }) {
  const { content, extensions = [] } = options;
  return new Editor({ element: document.createElement("div"), extensions: [editorCoreExtensions(), ...documentExtensions(), ...extensions], content });
}
