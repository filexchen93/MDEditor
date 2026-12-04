import {
  coreDialect,
  defaultMarkdownProfile,
  type MarkdownDialect,
  type MarkdownProfile,
} from "@mdeditor/markdown";
import type { EditorMode } from "./progressive-rendering.js";
export { createSourceSavePoint } from "./saved-document-state.js";
export { findWritingSymbols } from "./writing-symbols.js";
export type { SourceEditorSavePoint } from "./saved-document-state.js";

export {
  createMarkdownFormattingTransaction,
  createTableInsertionTransaction,
  runMarkdownFormat,
} from "./formatting.js";
export {
  collectDocumentOutline,
  createMarkdownAutoPairTransaction,
  createMarkdownImageInsertionTransaction,
  createEditorPreferencesExtension,
  createSourceEditor,
  createSourceEditorState,
  getFocusBlockRange,
  getTableCellTarget,
  headingPositionForFragment,
  linkTargetAtPosition,
  markdownLinkForOutlineHeading,
  readMarkdownHeadingLinks,
} from "./source-editor.js";
export type { HeadingLinkTarget } from "./source-editor.js";
export {
  calculateEditorStatistics,
  calculateTextStatistics,
} from "./statistics.js";
export {
  deriveOutlineSectionMoves,
  deriveOutlineView,
  expandOutlineAncestors,
} from "./outline.js";
export {
  prepareMarkdownFootnote,
  createMarkdownFootnoteReferenceEdit,
  createMarkdownFootnoteEdit,
} from "./footnote-editing.js";
export type { MarkdownFootnoteTarget } from "./footnote-editing.js";
export {
  prepareCodeFenceInfo,
  createCodeFenceInfoEdit,
  validateCodeFenceInfo,
  replaceCodeFenceLanguage,
} from "./code-language.js";
export type { CodeFenceInfoTarget, CodeFenceRange } from "./code-language.js";
export { reusableCodeLanguage } from "./code-language.js";
export {
  prepareMarkdownDocumentInformation,
  createMarkdownDocumentInformationEdit,
} from "./document-information.js";
export type { MarkdownDocumentInformationTarget } from "./document-information.js";
export {
  createDiagramInsertionTransaction,
  diagramTemplates,
} from "./diagram-insertion.js";
export type { DiagramTemplateId } from "./diagram-insertion.js";
export type { DiagramEditTarget } from "./diagram-editing.js";
export type { FormulaEditTarget, FormulaSource } from "./formula-editing.js";
export type { SectionPlacementSide } from "./block-move.js";
export type { OutlineSectionTarget } from "./outline.js";
export { installPreviewCodeCopy } from "./code-copy.js";
export type {
  ClipboardCopyFormat,
  ClipboardCopyResult,
} from "./clipboard-copy.js";
export {
  createTableEditTransaction,
  getTableEditAvailability,
  parseGfmTable,
  runTableEdit,
  serializeGfmTable,
} from "./table.js";
export {
  prepareTableResize,
  createTableResizeTransaction,
  getTableResizeImpact,
  validTableResizeSize,
  tableResizeLimits,
} from "./table-resize.js";
export type {
  TableResizeSize,
  TableResizeTarget,
  TableResizeImpact,
} from "./table-resize.js";
export {
  collectProgressiveDecorations,
  createEditorModeExtension,
  isProgressiveSyntaxActive,
  sanitizeImageSource,
} from "./progressive-rendering.js";
export {
  collectSpellcheckWords,
  createSpellcheckExtension,
  findMisspelledWords,
} from "./spellcheck.js";
export type { MarkdownFormatCommand } from "./formatting.js";
export {
  codeIndentWidths,
  parseCodeIndentWidth,
} from "./code-indent-preference.js";
export type { CodeIndentWidth } from "./code-indent-preference.js";
export type { TableInsertionSize } from "./formatting.js";
export {
  markdownLinkAtPosition,
  prepareMarkdownLink,
  createMarkdownLinkEdit,
  validateLinkSource,
  linkAddressFromClipboard,
} from "./link-editing.js";
export type { MarkdownLinkTarget } from "./link-editing.js";
export { getMarkdownFormattingContext } from "./formatting-context.js";
export type { EditorHistoryState } from "./editor-history.js";
export type { MarkdownFormattingContext } from "./formatting-context.js";
export type { MarkdownAlertTarget } from "./alert-editing.js";
export {
  MAX_CUSTOM_WORDS,
  normalizeCustomWord,
  parseCustomWords,
} from "./custom-dictionary.js";
export {
  markdownImageAtPosition,
  createMarkdownImageEdit,
} from "./image-editing.js";
export type { MarkdownImageTarget } from "./image-editing.js";
export type {
  EditorLineSeparator,
  EditorPreferences,
  FocusBlockRange,
  OutlineItem,
  OutlineListener,
  SourceEditor,
  SourceDocumentChange,
  SourceEditorChange,
  SourceEditorOptions,
  SourceLineColumn,
  SourceLineColumnContext,
  SourceLinkLocationOptions,
  SourceScrollAnchor,
  SourceSelectionMenuRequest,
  SourceEditorStateOptions,
  StatisticsListener,
} from "./source-editor.js";
export type { DocumentStatistics, TextStatistics } from "./statistics.js";
export type { DocumentSearchStatus } from "./document-search-tracker.js";
export type {
  Spellchecker,
  SpellcheckLanguage,
  SpellcheckWord,
} from "./spellcheck.js";
export type { OutlineSectionMoves, OutlineViewItem } from "./outline.js";
export type {
  GfmTableModel,
  TableAlignment,
  TableEditCommand,
} from "./table.js";
export type {
  ComplexBlockKind,
  ComplexBlockRenderer,
  ComplexBlockRenderers,
  ComplexRenderContext,
  EditorMode,
  ImageSourceResolver,
  ProgressiveDecorationKind,
  ProgressiveDecorationSpec,
} from "./progressive-rendering.js";

export interface EditorCoreConfig {
  readonly mode: EditorMode;
  readonly dialect: MarkdownDialect;
  readonly profile: MarkdownProfile;
}

export function createEditorCoreConfig(
  mode: EditorMode = "source",
): EditorCoreConfig {
  return { mode, dialect: coreDialect, profile: defaultMarkdownProfile };
}
export { codeLanguageChoices } from "@mdeditor/code-syntax";
