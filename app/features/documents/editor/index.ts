// The visual lesson editor's door (M17). Never re-exported from app/features/documents/index.ts: TipTap and the
// Markdown parser load only on the author's lesson page, lazily, never on learner pages (a test checks the import).

export { blockFields, checkField, fieldText, fieldValue, invalidFields, nodeTag } from "./block-fields";
export type { BlockField, BlockFieldKind, PropChange } from "./block-fields";
export { BlockMovesExtension, moveBlock, moveTarget, topLevelBlockAt } from "./block-moves";
export type { MoveBlockOptions, MoveDirection } from "./block-moves";
export { BlockProblemsExtension, locateProblems, problemsOf } from "./block-problems";
export type { BlockProblems, EditorProblem, LocatedProblems } from "./block-problems";
export { CodeColorsExtension } from "./code-colors";
export type { CodeToken, HighlightCode, HighlightOptions } from "./code-colors";
export { comarkToTiptap } from "./comark-to-tiptap";
export type { ComarkToTiptapOptions, ComarkToTiptapResult } from "./comark-to-tiptap";
export { editorBehaviour, looksLikeMarkdown, markdownPaste } from "./editor-behaviour";
export type { PasteMarkdownOptions } from "./editor-behaviour";
export { documentExtensions, documentSchema } from "./extensions";
export type { DocumentExtensionsOptions, NodeViews } from "./extensions";
export { finishImageBox, imageBoxes, insertImageBoxes } from "./image-uploads";
export type { EditPicture, EditedPicture, ImageSource, ImageUploadResult, SearchPhotos, UploadImage } from "./image-uploads";
export { normalizeDocument } from "./normalize-document";
export { documentToMarkdown, openDocument } from "./open-document";
export type { DocumentToMarkdownResult, OpenDocumentResult } from "./open-document";
export { PasteVideoExtension, pastedVideo } from "./paste-video";
export { SLASH_ITEMS, selectInserted, slashItemContent, toolbarGroups } from "./slash-items";
export type { SlashItem } from "./slash-items";
export { TabbedBlocksExtension, shownTab, tabPos } from "./tabbed-blocks";
export { DocumentTable } from "./table-commands";
export type { ColumnAlign } from "./table-commands";
export { tiptapToComark } from "./tiptap-to-comark";
export type { TiptapToComarkOptions, TiptapToComarkResult } from "./tiptap-to-comark";
export { TURN_INTO_TARGETS, TurnIntoExtension, turnIntoTargets } from "./turn-into";
export type { TurnIntoOptions, TurnIntoTarget } from "./turn-into";
