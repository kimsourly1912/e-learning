// The visual lesson editor's door (M17). Never re-exported from app/features/documents/index.ts: TipTap and the
// Markdown parser load only on the author's lesson page, lazily, never on learner pages (a test checks the import).

export { comarkToTiptap } from "./comark-to-tiptap";
export type { ComarkToTiptapOptions, ComarkToTiptapResult } from "./comark-to-tiptap";
export { documentExtensions, documentSchema } from "./extensions";
export { documentToMarkdown, openDocument } from "./open-document";
export type { DocumentToMarkdownResult, OpenDocumentResult } from "./open-document";
export { SLASH_ITEMS, slashItemContent } from "./slash-items";
export type { SlashItem } from "./slash-items";
export { tiptapToComark } from "./tiptap-to-comark";
export type { TiptapToComarkOptions, TiptapToComarkResult } from "./tiptap-to-comark";
