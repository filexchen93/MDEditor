import {
  codeLanguageForInfo,
  codeTokenHighlighter,
} from "@mdeditor/code-syntax";
import {
  cursorDocEnd,
  cursorDocStart,
  indentLess,
  insertTab,
  isolateHistory,
  redo,
  selectAll,
  undo,
} from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import {
  ensureSyntaxTree,
  indentUnit,
  syntaxTree,
  syntaxTreeAvailable,
  syntaxHighlighting,
} from "@codemirror/language";
import {
  findNext,
  findPrevious,
  getSearchQuery,
  openSearchPanel,
  replaceAll,
  replaceNext,
  SearchQuery,
  search as searchExtension,
  selectMatches,
  selectNextOccurrence,
  setSearchQuery,
} from "@codemirror/search";
import {
  Compartment,
  EditorSelection,
  EditorState,
  Facet,
  Prec,
  StateEffect,
  Text,
  Transaction,
  type ChangeSpec,
  type Extension,
  type TransactionSpec,
} from "@codemirror/state";
import {
  prepareContextSelection,
  type ContextSelection,
} from "./context-selection.js";
import { matchTableKeyboardShortcut } from "./table-keyboard.js";
import { prepareCurrentBlockDeletion } from "./block-deletion.js";
import { prepareStyleScopeDeletion } from "./style-scope-deletion.js";
import { prepareSentenceLineDeletion } from "./sentence-line-deletion.js";
import {
  prepareBlockDuplicate,
  prepareBlockMove,
  prepareSectionMove,
  prepareSectionPlacement,
  type BlockMoveDirection,
  type SectionPlacementSide,
} from "./block-move.js";
import {
  applyCurrentWordDeletion,
  matchWordDeletionShortcut,
  prepareCurrentWordDeletion,
} from "./word-editing.js";
import { dispatchEditorTransactions } from "./selection-history.js";
import {
  createSelectionInputTransaction,
  selectionInputEnabled,
} from "./selection-input.js";
import {
  captureSourceSavePoint,
  createSavedDocumentState,
  getSourceSavePointStatus,
  recordSourceSavePoint,
  savedDocumentState,
  type SourceEditorSavePoint,
} from "./saved-document-state.js";
import { runListIndent } from "./list-indent.js";
import { viewportResizeIntent } from "./viewport-visibility.js";
import {
  adjacentOutlineItem,
  emptyOutlineFolds,
  mapOutlineFolds,
  outlineFoldsFor,
  outlineItemAt,
  outlineSectionRange,
  outlineSectionMoveHistory,
  outlineSectionTargets,
  type OutlineSectionTarget,
  resolveOutlineFolds,
  type OutlineSourceItem,
} from "./outline.js";
import {
  documentSearchTracker,
  type SearchStatusListener,
} from "./document-search-tracker.js";
import {
  documentSearchScope,
  documentSearchScopeTest,
  setDocumentSearchScope,
  type DocumentSearchScope,
} from "./document-search-scope.js";
import { syntaxTreeAt } from "./syntax-context.js";
import { emojiCompletionExtension } from "./emoji-completion.js";
import { containerBreakText, lineContentStart } from "./container-prefix.js";
import { readContainerSource } from "./container-source.js";
import {
  prepareFinishMathBlock,
  prepareTypedMathBlockEnter,
} from "./math-block-editing.js";
import {
  createMarkdownAlertEdit,
  prepareMarkdownAlert,
  type MarkdownAlertTarget,
} from "./alert-editing.js";
import {
  prepareMarkdownFootnote,
  createMarkdownFootnoteEdit,
  createMarkdownFootnoteReferenceEdit,
  type MarkdownFootnoteTarget,
} from "./footnote-editing.js";
import {
  prepareMarkdownDocumentInformation,
  createMarkdownDocumentInformationEdit,
  type MarkdownDocumentInformationTarget,
} from "./document-information.js";
import type {
  DocumentInformationPatch,
  MarkdownAlertKind,
} from "@mdeditor/markdown";
import {
  footnoteNavigationState,
  navigateMarkdownFootnote,
} from "./footnote-navigation.js";
import {
  createDiagramInsertionTransaction,
  type DiagramTemplateId,
} from "./diagram-insertion.js";
import {
  createDiagramEdit,
  prepareDiagramEdit,
  readDiagramSource,
  type DiagramEditTarget,
} from "./diagram-editing.js";
import {
  createFormulaEdit,
  prepareFormulaEdit,
  readFormulaSource,
  type FormulaEditTarget,
  type FormulaSource,
} from "./formula-editing.js";
import { createEditorPreferencesUpdater } from "./editor-preferences.js";
import {
  codeBlockAt,
  codeTextAtRange,
  type CodeBlockTarget,
} from "./code-copy.js";
import {
  codeBodySelection,
  prepareCodeBodySelection,
} from "./code-selection.js";
import { canAutoIndentCode, prepareCodeIndentation } from "./code-indent.js";
import {
  codeIndentWidthPreference,
  parseCodeIndentWidth,
  type CodeIndentWidth,
} from "./code-indent-preference.js";
import { prepareManualCodeIndentation } from "./manual-code-indent.js";
import {
  prepareCodeFenceInfo,
  createCodeFenceInfoEdit,
  createCodeFenceSelectionRestore,
  requestCodeFenceInfo,
  codeFenceDefaults,
  prepareTypedCodeFenceEnter,
  reusableCodeLanguage,
  usedCodeFenceLanguage,
  type CodeFenceInfoTarget,
  type CodeFenceRange,
} from "./code-language.js";
import {
  historyTrackerPlugin,
  type EditorHistoryState,
} from "./editor-history.js";
import type { MarkdownParser } from "@lezer/markdown";
import {
  Decoration,
  highlightTrailingWhitespace,
  highlightWhitespace,
  keymap,
  placeholder,
  ViewPlugin,
  type DecorationSet,
  type EditorView as EditorViewType,
  type ViewUpdate,
} from "@codemirror/view";
import { basicSetup, EditorView } from "codemirror";
import { isLiteralBlockCaret } from "./structural-selection.js";
import {
  dismissLinkEditTooltip,
  linkEditTooltip,
  showLinkEditTooltip,
} from "./link-edit-tooltip.js";
import {
  createTypingStyleExtension,
  typingStyleState,
} from "./typing-style.js";
import {
  allocateMarkdownHeadingName,
  createMarkdownHeadingSlug,
  markdownHeadingLabel,
  normalizeMarkdownHeadingBreaks,
  defaultMarkdownProfile,
  renderMarkdownToSafeHtml,
  sanitizeRenderedMarkdown,
  renderedMarkdownToPlainText,
  type ImagePresentation,
  type MarkdownProfile,
} from "@mdeditor/markdown";

import {
  createEditorModeExtension,
  readComplexPreviewSource,
  type ComplexBlockRenderers,
  type EditorMode,
  type ImageSourceResolver,
} from "./progressive-rendering.js";
import {
  createTableInsertionTransaction,
  runMarkdownFormat,
  type MarkdownFormatCommand,
  type TableInsertionSize,
} from "./formatting.js";
import {
  prepareMarkdownLink,
  markdownLinkAtPosition,
  createMarkdownLinkEdit,
  createMarkdownLinkPaste,
  escapeMarkdownLinkLabel,
  workspaceLinkAddressCheck,
  type MarkdownLinkTarget,
} from "./link-editing.js";
import {
  getMarkdownFormattingContext,
  type MarkdownFormattingContext,
} from "./formatting-context.js";
import {
  calculateEditorStatistics,
  type DocumentStatistics,
} from "./statistics.js";
import {
  findTablePosition,
  getTableEditAvailability,
  isTableAlignmentCommand,
  parseTableRow,
  runTableEdit,
  tableCellRange,
  tableAlignmentCommands,
  type TableContextMenuActions,
  type TableEditCommand,
} from "./table.js";
import {
  prepareTableResize,
  createTableResizeTransaction,
  createTableResizeSelectionRestore,
  type TableResizeTarget,
  type TableResizeSize,
} from "./table-resize.js";
import {
  copyMarkdownAsPlainText,
  insertClipboardText,
  markdownClipboard,
} from "./clipboard.js";
import {
  prepareClipboardCopy,
  type ClipboardCopyFormat,
  type ClipboardCopyResult,
} from "./clipboard-copy.js";
import {
  editingMarkdownProfile,
  markdownPairingEnabled,
  rootMathRangeIndex,
} from "./editing-context.js";
import { createBlockMathParser } from "./block-math-parser.js";
import { plainWordRunSyntax } from "./plain-word-parser.js";
import { createPlainParagraphReuse } from "./plain-paragraph-reuse.js";
import {
  highlightSyntax,
  htmlTextStyleSyntax,
  scriptDelimiterSyntax,
} from "./underline-syntax.js";
import {
  documentInformationSyntax,
  withDocumentInformationSyntax,
} from "./document-information-parser.js";
import { footnoteReferenceSyntax } from "./footnote-parser.js";
import {
  editPreviewCell,
  clearPreviewTableSelection,
  focusPreviewCell,
  getPreviewTableClipboardTarget,
  pastePlainPreviewTableText,
  previewCellState,
  previewTableSelectionElement,
  previewTableContextMenu,
  tablePreviewHistory,
  editPreviewTable,
  requestTableResize,
  runTableKeyboardShortcut,
  isPreviewTableComposing,
  selectTableContext,
  syncPreviewCellSelection,
} from "./table-preview.js";
import {
  createSpellcheckExtension,
  spellcheckDisabledExtension,
  type SpellcheckLanguage,
} from "./spellcheck.js";
import {
  createMarkdownImageEdit,
  markdownImageAtPosition,
  type MarkdownImageTarget,
} from "./image-editing.js";

export type EditorLineSeparator = "\n" | "\r\n";

export interface SourceDocumentChange {
  /** CodeMirror UTF-16 document length (line separators count as one). */
  readonly length: number;
  readonly hasFinalNewline: boolean;
  /** Present only when save-point tracking is enabled. */
  readonly atSavePoint?: boolean;
}

export interface SourceEditorOptions {
  readonly parent: HTMLElement;
  readonly text: string;
  readonly trackSavePoints?: boolean;
  readonly initiallyDirty?: boolean;
  readonly placeholder?: string;
  readonly lineSeparator?: EditorLineSeparator;
  readonly readOnly?: boolean;
  readonly fontSize?: number;
  readonly lineWrapping?: boolean;
  readonly showWhitespace?: boolean;
  readonly codeLineNumbers?: boolean;
  readonly defaultCodeLanguage?: string;
  readonly applyCodeLanguageToTypedFences?: boolean;
  readonly autoIndentCodeOnShiftTab?: boolean;
  readonly codeIndentWidth?: CodeIndentWidth | null;
  readonly focusMode?: boolean;
  readonly typewriterMode?: boolean;
  readonly markdownAutoPair?: boolean;
  readonly emojiSuggestions?: boolean;
  readonly copyMarkdownAsPlainText?: boolean;
  readonly spellcheckEnabled?: boolean;
  readonly spellcheckLanguage?: SpellcheckLanguage;
  readonly customWords?: readonly string[];
  readonly onAddCustomWord?: (word: string) => void;
  readonly onImageContextMenu?: (target: MarkdownImageTarget) => void;
  readonly onSelectionContextMenu?: (
    request: SourceSelectionMenuRequest,
  ) => boolean;
  readonly mode?: EditorMode;
  readonly complexRenderers?: ComplexBlockRenderers;
  readonly markdownProfile?: MarkdownProfile;
  /** Bounded-cost notification; read getText() when a snapshot is needed. */
  readonly onDocumentChange?: (change: SourceDocumentChange) => void;
  /** Opt-in full-text snapshot on every document change. */
  readonly onTextChange?: (text: string) => void;
  readonly onLinkActivate?: (target: string) => void;
  readonly onEditLink?: (target: MarkdownLinkTarget) => void;
  readonly isWorkspaceLinkAddress?: (target: string) => boolean;
  readonly resolveImageSource?: ImageSourceResolver;
  readonly onImageFiles?: (files: readonly File[]) => void;
  readonly onSearchRequest?: () => void;
  readonly onTableResize?: () => void;
  readonly onCodeFenceInfo?: (range: CodeFenceRange) => void;
  readonly onUseCodeLanguage?: (language: string) => void;
}

export interface SourceEditorStateOptions {
  readonly text: string;
  readonly trackSavePoints?: boolean;
  readonly initiallyDirty?: boolean;
  readonly placeholder?: string;
  readonly lineSeparator?: EditorLineSeparator;
  readonly readOnly?: boolean;
  readonly fontSize?: number;
  readonly lineWrapping?: boolean;
  readonly showWhitespace?: boolean;
  readonly codeLineNumbers?: boolean;
  readonly defaultCodeLanguage?: string;
  readonly applyCodeLanguageToTypedFences?: boolean;
  readonly autoIndentCodeOnShiftTab?: boolean;
  readonly codeIndentWidth?: CodeIndentWidth | null;
  readonly focusMode?: boolean;
  readonly typewriterMode?: boolean;
  readonly markdownAutoPair?: boolean;
  readonly emojiSuggestions?: boolean;
  readonly copyMarkdownAsPlainText?: boolean;
  readonly spellcheckEnabled?: boolean;
  readonly spellcheckLanguage?: SpellcheckLanguage;
  readonly customWords?: readonly string[];
  readonly onAddCustomWord?: (word: string) => void;
  readonly onImageContextMenu?: (target: MarkdownImageTarget) => void;
  readonly onSelectionContextMenu?: (
    request: SourceSelectionMenuRequest,
  ) => boolean;
  readonly mode?: EditorMode;
  readonly markdownProfile?: MarkdownProfile;
  readonly onDocumentChange?: (change: SourceDocumentChange) => void;
  readonly onTextChange?: (text: string) => void;
  readonly onLinkActivate?: (target: string) => void;
  readonly onEditLink?: (target: MarkdownLinkTarget) => void;
  readonly isWorkspaceLinkAddress?: (target: string) => boolean;
  readonly resolveImageSource?: ImageSourceResolver;
  readonly onImageFiles?: (files: readonly File[]) => void;
  readonly onSearchRequest?: () => void;
  readonly onTableResize?: () => void;
  readonly onCodeFenceInfo?: (range: CodeFenceRange) => void;
  readonly onUseCodeLanguage?: (language: string) => void;
}

export interface SourceSelectionMenuRequest {
  readonly x: number;
  readonly y: number;
  readonly hasSelection: boolean;
  readonly linkDestination?: string;
  readonly editableLink?: MarkdownLinkTarget;
  readonly code?: CodeBlockTarget & { readonly autoIndent: boolean };
  readonly formula?: FormulaSource;
  readonly diagramSource?: string;
  readonly table?: TableContextMenuActions;
  readonly isCurrent: () => boolean;
}

type ClipboardActionResult =
  "applied" | "empty" | "failed" | "cancelled" | "unavailable";

export interface SourceEditorSearchOptions {
  readonly caseSensitive: boolean;
  readonly wholeWord: boolean;
  readonly regularExpression: boolean;
  readonly literalSelection?: boolean;
}

export type SourceEditorSearchAction =
  "update" | "next" | "previous" | "selectMatches" | "replace" | "replaceAll";

const documentSelectionCommands = {
  all: selectAll,
  word: selectNextOccurrence,
  start: cursorDocStart,
  end: cursorDocEnd,
} as const;

export interface SourceLineColumn {
  readonly line: number;
  readonly column: number;
}

export interface SourceLineColumnContext extends SourceLineColumn {
  readonly lineCount: number;
}

export type SourceLineColumnResolution =
  | { readonly kind: "position"; readonly position: number }
  | { readonly kind: "line" | "column"; readonly maximum: number }
  | { readonly kind: "insideCharacter" };

export interface SourceEditor {
  readonly getText: () => string;
  readonly captureSavePoint: () => SourceEditorSavePoint;
  readonly recordSavePoint: (point: SourceEditorSavePoint) => boolean;
  readonly getSelection: () => {
    readonly anchor: number;
    readonly head: number;
  };
  readonly getLineColumn: () => SourceLineColumnContext;
  readonly resolveLineColumn: (
    location: SourceLineColumn,
  ) => SourceLineColumnResolution;
  readonly restoreSelection: (selection: {
    readonly anchor: number;
    readonly head: number;
  }) => void;
  readonly focus: () => void;
  readonly separateUndoGroup: () => void;
  readonly replaceText: (text: string) => void;
  readonly applyTextChange: (
    change: SourceEditorChange | readonly SourceEditorChange[],
    userEvent?: string,
  ) => void;
  readonly getScrollAnchor: (range?: {
    readonly line: number;
    readonly endLine: number;
  }) => SourceScrollAnchor;
  readonly captureLinkLocation: (options?: SourceLinkLocationOptions) => {
    readonly restore: () => SourceScrollAnchor | undefined;
    readonly dispose: () => void;
  };
  /** A focused, fully visible source-table caret; reading positions stay separate. */
  readonly getVisibleTableLine: () => number | null;
  readonly scrollToAnchor: (
    anchor: SourceScrollAnchor,
    onSettled?: (actual: SourceScrollAnchor, cancelled?: boolean) => void,
  ) => void;
  readonly setScrollListener: (
    listener:
      ((reason?: "input" | "layout" | "edit" | "reveal") => void) | null,
  ) => void;
  readonly getSelectedText: () => string;
  readonly getSearchSelection: () => string | null;
  readonly getClipboardText: (
    format: ClipboardCopyFormat,
  ) => ClipboardCopyResult;
  readonly getCodeBlockCopy: (target?: CodeBlockTarget) => ClipboardCopyResult;
  readonly autoIndentCodeBlock: (
    target?: CodeBlockTarget,
  ) => "applied" | "unchanged" | "unsupported" | "unavailable" | "selection";
  readonly insertMarkdownText: (text: string) => boolean;
  readonly pastePlainText: (
    readText: () => Promise<string>,
    stillWanted?: () => boolean,
  ) => Promise<ClipboardActionResult>;
  readonly pasteClipboard: (
    read: () => Promise<DataTransfer>,
    stillWanted?: () => boolean,
  ) => Promise<ClipboardActionResult>;
  readonly copyContextSelection: (
    write: (data: DataTransfer) => Promise<void>,
    cut: boolean,
    stillWanted: () => boolean,
    allowLinewise?: boolean,
  ) => Promise<ClipboardActionResult>;
  readonly getImageTarget: (
    selectionOnly?: boolean,
  ) => MarkdownImageTarget | null;
  readonly finishMathBlock: () => boolean;
  readonly getFormulaEditTarget: () => FormulaEditTarget | null;
  readonly getFormulaCopyTarget: () =>
    (FormulaSource & { readonly isCurrent: () => boolean }) | null;
  readonly editFormula: (target: FormulaEditTarget, source: string) => boolean;
  readonly getAlertTarget: () => MarkdownAlertTarget | null;
  readonly editAlert: (kind: MarkdownAlertKind) => boolean;
  readonly getLinkTarget: () => MarkdownLinkTarget | null;
  readonly getRemovableLinkTarget: () => MarkdownLinkTarget | null;
  readonly insertDocumentLink: (
    label: string,
    address: string,
    position?: number,
  ) => boolean;
  readonly documentLinkDropPoint: (
    x: number,
    y: number,
  ) => {
    readonly position: number;
    readonly left: number;
    readonly top: number;
    readonly height: number;
  } | null;
  readonly getLinkDestination: () => string | null;
  readonly getFootnoteTarget: (
    intent?: "default" | "reference",
  ) => MarkdownFootnoteTarget | null;
  readonly insertFootnoteReference: (
    target: MarkdownFootnoteTarget,
    identifier: string,
  ) => boolean;
  readonly getDocumentInformationTarget: () => MarkdownDocumentInformationTarget;
  readonly editDocumentInformation: (
    target: MarkdownDocumentInformationTarget,
    patch: DocumentInformationPatch,
  ) => string | null;
  readonly navigateFootnote: () => boolean;
  readonly editFootnote: (
    target: MarkdownFootnoteTarget,
    content: string,
  ) => boolean;
  readonly editLink: (
    target: MarkdownLinkTarget,
    label: string,
    source: string,
    remove?: boolean,
  ) => boolean;
  readonly editLinkToHeading: (
    target: MarkdownLinkTarget,
    label: string,
    heading: HeadingLinkTarget,
    isCurrent: () => boolean,
    source?: string,
  ) => Promise<"applied" | "missing" | "unavailable" | "cancelled">;
  readonly editImage: (
    target: MarkdownImageTarget,
    alt: string,
    source?: string,
    scope?: "current" | "definition",
    presentation?: ImagePresentation,
  ) => boolean;
  readonly format: (command: MarkdownFormatCommand) => void;
  readonly undo: () => boolean;
  readonly redo: () => boolean;
  readonly insertTask: () => void;
  readonly insertTable: (size?: TableInsertionSize) => boolean;
  readonly insertDiagram: (template: DiagramTemplateId) => boolean;
  readonly getDiagramEditTarget: () => DiagramEditTarget | null;
  readonly getDiagramImageTarget: () => {
    readonly source: string;
    readonly isCurrent: () => boolean;
  } | null;
  readonly editDiagram: (target: DiagramEditTarget, source: string) => boolean;
  readonly editTable: (command: TableEditCommand) => boolean;
  readonly getTableResizeTarget: () => TableResizeTarget | null;
  readonly getCodeFenceInfoTarget: (
    range?: CodeFenceRange,
  ) => CodeFenceInfoTarget | null;
  readonly editCodeFenceInfo: (
    target: CodeFenceInfoTarget,
    info: string,
  ) => boolean;
  readonly restoreCodeFenceInfoSelection: (
    target: CodeFenceInfoTarget,
  ) => boolean;
  readonly resizeTable: (
    target: TableResizeTarget,
    size: TableResizeSize,
  ) => boolean;
  readonly restoreTableResizeSelection: (target: TableResizeTarget) => boolean;
  readonly openSearch: () => boolean;
  readonly runSearch: (
    query: string,
    replacement: string,
    options: SourceEditorSearchOptions,
    action: SourceEditorSearchAction,
  ) => boolean;
  readonly toggleSearchScope: () => boolean;
  readonly setSearchStatusListener: (
    listener: SearchStatusListener | null,
  ) => void;
  readonly revealPosition: (position: number) => void;
  readonly revealAdjacentHeading: (
    direction: -1 | 1,
    stillWanted?: () => boolean,
  ) => Promise<"revealed" | "missing" | "cancelled">;
  /** Reveal the current editing head without changing any selection ranges. */
  readonly revealSelection: () => void;
  readonly isComposing: () => boolean;
  /** Accept a selection request, completing bounded parser work if necessary. */
  readonly selectContext: (
    kind: ContextSelection,
    isCurrent?: () => boolean,
  ) => boolean;
  readonly selectDocument: (
    kind: keyof typeof documentSelectionCommands,
  ) => boolean;
  readonly selectCodeBody: (block?: CodeBlockTarget) => boolean;
  readonly selectSection: (
    outlineFrom?: number,
    isCurrent?: () => boolean,
  ) => Promise<"selected" | "missing" | "cancelled">;
  readonly deleteWord: (isCurrent?: () => boolean) => boolean;
  readonly deleteBlock: (isCurrent?: () => boolean) => boolean;
  readonly deleteStyleScope: (
    isCurrent?: () => boolean,
    onNoScope?: () => void,
  ) => boolean;
  readonly deleteSentenceOrLine: (
    isCurrent?: () => boolean,
    onNoScope?: () => void,
  ) => boolean;
  readonly moveBlock: (
    direction: BlockMoveDirection,
    isCurrent?: () => boolean,
    onUnavailable?: () => void,
    listOnly?: boolean,
  ) => boolean;
  readonly moveSection: (
    direction: BlockMoveDirection,
    isCurrent?: () => boolean,
    onUnavailable?: () => void,
    outlineFrom?: number,
  ) => boolean;
  readonly getSectionPlacementTargets: (
    items: readonly OutlineItem[],
    from: number,
  ) => readonly OutlineSectionTarget[];
  readonly placeSection: (
    items: readonly OutlineItem[],
    from: number,
    target: number,
    side: SectionPlacementSide,
    stillWanted: () => boolean,
  ) => Promise<"applied" | "unavailable" | "cancelled">;
  readonly duplicateBlock: (
    isCurrent?: () => boolean,
    onUnavailable?: () => void,
    listOnly?: boolean,
  ) => boolean;
  readonly revealHeading: (
    fragment: string,
    isCurrent?: () => boolean,
  ) => Promise<"revealed" | "missing" | "cancelled">;
  readonly readHeadingLinks: (
    isCurrent: () => boolean,
    currentFragment?: string,
  ) => Promise<readonly HeadingLinkTarget[] | null>;
  readonly insertImageReference: (
    markdownPath: string,
    suggestedAlt: string,
  ) => boolean;
  readonly setOutlineListener: (listener: OutlineListener | null) => void;
  readonly isOutlineCurrent: (items: readonly OutlineItem[]) => boolean;
  readonly setOutlineCollapsedItems: (
    items: readonly OutlineItem[],
    update: (collapsed: ReadonlySet<number>) => ReadonlySet<number>,
  ) => void;
  readonly setOutlineReadingAnchor: (anchor: SourceScrollAnchor | null) => void;
  readonly setStatisticsListener: (listener: StatisticsListener | null) => void;
  readonly setFormattingListener: (listener: FormattingListener | null) => void;
  readonly setHistoryListener: (
    listener: ((state: EditorHistoryState) => void) | null,
  ) => void;
  readonly setWritingWidth: (width: number | "fill") => void;
  readonly setWritingSpacing: (
    lineHeight: number | null,
    paragraphGap: number | null,
  ) => void;
  readonly setPreferences: (preferences: EditorPreferences) => void;
  readonly setMarkdownProfile: (profile: MarkdownProfile) => void;
  readonly getMode: () => EditorMode;
  readonly setMode: (mode: EditorMode) => void;
  readonly destroy: () => void;
}

export interface SourceEditorChange {
  readonly from: number;
  readonly to: number;
  readonly insert: string;
}

export interface SourceScrollAnchor {
  readonly line: number;
  readonly fraction: number;
  readonly edge?: "start" | "end";
  /** Exclusive end line when fraction spans a measured block of source lines. */
  readonly endLine?: number;
}

export interface SourceLinkLocationOptions {
  readonly preview?: SourceScrollAnchor;
  readonly source?: SourceScrollAnchor;
  readonly revealSelection?: boolean;
}

export interface EditorPreferences {
  readonly fontSize: number;
  readonly lineWrapping: boolean;
  readonly showWhitespace?: boolean;
  readonly codeLineNumbers?: boolean;
  readonly defaultCodeLanguage?: string;
  readonly applyCodeLanguageToTypedFences?: boolean;
  readonly autoIndentCodeOnShiftTab?: boolean;
  readonly codeIndentWidth?: CodeIndentWidth | null;
  readonly focusMode?: boolean;
  readonly typewriterMode?: boolean;
  readonly markdownAutoPair?: boolean;
  readonly emojiSuggestions?: boolean;
  readonly copyMarkdownAsPlainText?: boolean;
  readonly spellcheckEnabled?: boolean;
  readonly spellcheckLanguage?: SpellcheckLanguage;
  readonly customWords?: readonly string[];
  readonly onAddCustomWord?: (word: string) => void;
}

export interface OutlineItem {
  readonly level: number;
  readonly text: string;
  readonly from: number;
  readonly documentHeading?: boolean;
  readonly anchorText?: string;
}

export interface HeadingLinkTarget {
  readonly label: string;
  readonly fragment: string;
  readonly line: number;
  readonly current?: true;
}

export type OutlineListener = (
  items: readonly OutlineItem[],
  current: OutlineItem | null,
  collapsed: ReadonlySet<number>,
) => void;
export type StatisticsListener = (statistics: DocumentStatistics) => void;
type FormattingListener = (
  context: MarkdownFormattingContext,
  hasLinkDestination: boolean,
  hasRemovableLink: boolean,
) => void;

export function linkTargetAtPosition(
  state: EditorState,
  position: number,
  parsedTree?: ReturnType<typeof syntaxTree>,
): string | null {
  const target = markdownLinkAtPosition(
    state,
    Math.max(0, Math.min(position, state.doc.length)),
    true,
    parsedTree,
  );
  return usableLinkDestination(target?.source);
}

function usableLinkDestination(source: string | undefined): string | null {
  const normalized = source?.trim();
  if (!normalized) return null;
  const hasControlCharacter = Array.from(normalized).some((character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    return codePoint <= 0x1f || codePoint === 0x7f;
  });
  return hasControlCharacter ? null : normalized;
}

function editableLink(target: MarkdownLinkTarget | null) {
  return target && (target.source !== "" || /\]\(\s*\)$/u.test(target.markdown))
    ? target
    : null;
}

function removableLinkForSelection(
  state: EditorState,
  target: MarkdownLinkTarget | null,
) {
  const { main, ranges } = state.selection;
  return ranges.length === 1 &&
    target &&
    target.from <= main.from &&
    main.to <= target.to
    ? editableLink(target)
    : null;
}

function activateLinkAtPosition(
  state: EditorState,
  position: number,
  onLinkActivate: ((target: string) => void) | undefined,
): boolean {
  if (onLinkActivate === undefined) return false;
  const target = linkTargetAtPosition(state, position);
  if (target === null) return false;
  onLinkActivate(target);
  return true;
}

const supportedImageMimeTypes = new Set([
  "image/avif",
  "image/gif",
  "image/jpeg",
  "image/png",
  "image/webp",
]);

function supportedImageFiles(files: FileList | null): readonly File[] {
  return files === null
    ? []
    : Array.from(files).filter((file) =>
        supportedImageMimeTypes.has(file.type.toLocaleLowerCase()),
      );
}

function hasSupportedImageTransfer(data: DataTransfer | null): boolean {
  return (
    data !== null &&
    (supportedImageFiles(data.files).length > 0 ||
      Array.from(data.items).some(
        (item) =>
          item.kind === "file" &&
          supportedImageMimeTypes.has(item.type.toLocaleLowerCase()),
      ))
  );
}

const renderedHeadingPrefix = "md-heading-";

function canonicalOutlineHeadings(items: readonly OutlineItem[]) {
  const headings = items.map((item) => ({
    item,
    base: createMarkdownHeadingSlug(item.anchorText ?? item.text),
  }));
  const names = new Set(headings.map(({ base }) => base));
  const occupied = new Set<string>();
  const counts = new Map<string, number>();
  return headings.map(({ item, base }) => ({
    item,
    slug: allocateMarkdownHeadingName(base, names, occupied, counts),
  }));
}

function outlineHeadingLink(item: OutlineItem, slug: string) {
  const text = markdownHeadingLabel(item.anchorText ?? item.text)
    .replace(/\s+/gu, " ")
    .trim();
  return {
    label: text || item.text,
    fragment: `#${renderedHeadingPrefix}${slug}`,
  };
}

export function markdownLinkForOutlineHeading(
  items: readonly OutlineItem[],
  from: number,
): string | null {
  const target = canonicalOutlineHeadings(items).find(
    ({ item }) => item.from === from,
  );
  if (!target) return null;
  const { label, fragment } = outlineHeadingLink(target.item, target.slug);
  return `[${escapeMarkdownLinkLabel(label)}](${fragment})`;
}

function decodeHeadingFragment(fragment: string): string | null {
  try {
    return decodeURIComponent(fragment.replace(/^#/, ""));
  } catch {
    return null;
  }
}

export function headingPositionForFragment(
  state: EditorState,
  fragment: string,
  outline?: readonly OutlineItem[],
): number | null {
  const decoded = decodeHeadingFragment(fragment);
  if (decoded === null) return null;
  if (decoded === "") return 0;
  if (outline === undefined && !syntaxTreeAvailable(state, state.doc.length))
    return null;
  const items =
    outline ??
    collectDocumentOutline(state, syntaxTreeAt(state, state.doc.length));
  return resolveOutlineHeadingPosition(
    state,
    decoded,
    items,
    canonicalOutlineHeadings(items),
  );
}

function resolveOutlineHeadingPosition(
  state: EditorState,
  decoded: string,
  items: readonly OutlineItem[],
  canonicalTargets: ReturnType<typeof canonicalOutlineHeadings>,
) {
  const normalized = decoded.normalize("NFKC").toLocaleLowerCase();
  const withoutExportPrefix = normalized.replace(/^md-heading-/, "");
  const canonical = canonicalTargets.find(
    (target) => target.slug === withoutExportPrefix,
  );
  if (canonical !== undefined) return canonical.item.from;
  const occupied = new Set(canonicalTargets.map(({ slug }) => slug));
  const legacyDuplicates = new Map<string, number>();
  const legacyTargets: { slug: string; from: number }[] = [];
  for (const item of items) {
    const raw = state.doc
      .sliceString(item.from, state.doc.lineAt(item.from).to)
      .replace(/[\t ]+#+[\t ]*$/u, "")
      .trim();
    const legacyBase = createMarkdownHeadingSlug(raw || item.text);
    const legacyDuplicate = legacyDuplicates.get(legacyBase) ?? 0;
    legacyDuplicates.set(legacyBase, legacyDuplicate + 1);
    const slug = `${legacyBase}${legacyDuplicate === 0 ? "" : `-${legacyDuplicate + 1}`}`;
    if (!occupied.has(slug)) {
      occupied.add(slug);
      legacyTargets.push({ slug, from: item.from });
    }
  }
  return (
    legacyTargets.find((target) => target.slug === withoutExportPrefix)?.from ??
    items.find(
      (item) => normalized === item.text.normalize("NFKC").toLocaleLowerCase(),
    )?.from ??
    null
  );
}

export function createMarkdownImageInsertionTransaction(
  state: EditorState,
  markdownPath: string,
  suggestedAlt: string,
): Transaction | null {
  if (
    state.readOnly ||
    markdownPath === "" ||
    Array.from(markdownPath).some((character) => {
      const codePoint = character.codePointAt(0) ?? 0;
      return codePoint <= 0x20 || codePoint === 0x7f;
    })
  ) {
    return null;
  }
  const range = state.selection.main;
  const selected = state.sliceDoc(range.from, range.to).trim();
  const alt = (selected || suggestedAlt || "图片")
    .replace(/\\/gu, "\\\\")
    .replace(/\]/gu, "\\]");
  const markdown = `![${alt}](${markdownPath})`;
  return state.update({
    changes: { from: range.from, to: range.to, insert: markdown },
    selection: { anchor: range.from + markdown.length },
    userEvent: "input.image-import",
  });
}

const coreMarkdownExtensions = {
  // markdownLanguage supplies GFM. Keep optional superscript, subscript and
  // emoji syntax outside the project's declared core dialect.
  remove: ["Superscript", "Subscript", "Emoji"],
  defineNodes: [
    ...htmlTextStyleSyntax.defineNodes,
    ...highlightSyntax.defineNodes,
  ],
  parseInline: [
    ...plainWordRunSyntax.parseInline,
    ...htmlTextStyleSyntax.parseInline,
    ...highlightSyntax.parseInline,
  ],
} as const;
const blockMathParser = createBlockMathParser(
  (markdownLanguage.parser as MarkdownParser).configure([
    coreMarkdownExtensions,
    documentInformationSyntax,
  ]),
);

const editorMarkdown = new Compartment();

function createEditorMarkdown(profile: MarkdownProfile): Extension {
  return [
    withDocumentInformationSyntax(
      markdown({
        base: markdownLanguage,
        pasteURLAsLink: false,
        codeLanguages: codeLanguageForInfo,
        extensions: [
          coreMarkdownExtensions,
          ...(profile.features.scriptDelimiters ? [scriptDelimiterSyntax] : []),
          ...(profile.features.footnotes ? [footnoteReferenceSyntax] : []),
          ...(profile.features.blockMath ? [blockMathParser] : []),
          createPlainParagraphReuse(),
        ],
      }),
      profile.features.frontMatter,
    ),
    editingMarkdownProfile.of(profile),
  ];
}

const searchPhrases = {
  Find: "查找",
  Replace: "替换",
  next: "下一个",
  previous: "上一个",
  all: "全部",
  "match case": "区分大小写",
  regexp: "正则表达式",
  "by word": "全字匹配",
  replace: "替换",
  "replace all": "全部替换",
  close: "关闭查找",
} as const;

const headingLevels = new Map<string, number>([
  ["ATXHeading1", 1],
  ["ATXHeading2", 2],
  ["ATXHeading3", 3],
  ["ATXHeading4", 4],
  ["ATXHeading5", 5],
  ["ATXHeading6", 6],
  ["SetextHeading1", 1],
  ["SetextHeading2", 2],
]);

// These Markdown blocks cannot contain headings. Do not walk their inline or
// embedded-language trees when collecting the document outline.
const outlineLeafBlocks = new Set([
  "Paragraph",
  "FencedCode",
  "CodeBlock",
  "HTMLBlock",
  "LinkReference",
  "Table",
]);

/** Derives disposable outline metadata from a Markdown syntax tree. */
export function collectDocumentOutline(
  state: EditorState,
  tree: ReturnType<typeof syntaxTree> = syntaxTree(state),
): readonly OutlineItem[] {
  const items: OutlineItem[] = [];
  tree.iterate({
    enter(node) {
      const item = outlineItemForNode(
        state,
        tree,
        node.name,
        node.from,
        node.to,
      );
      if (item !== null) {
        items.push(item);
        return false;
      }
      return !outlineLeafBlocks.has(node.name);
    },
  });
  return items;
}

function outlineItemForNode(
  state: EditorState,
  tree: ReturnType<typeof syntaxTree>,
  name: string,
  from: number,
  to: number,
): OutlineItem | null {
  const level = headingLevels.get(name);
  if (level === undefined) return null;

  const raw = state.sliceDoc(from, to);
  if (name.startsWith("ATXHeading")) {
    const prefix = /^ {0,3}#{1,6}(?:[\t ]+|$)/u.exec(raw)?.[0] ?? "";
    const text = normalizeMarkdownHeadingBreaks(
      raw
        .replace(/[\t ]+#+[\t ]*$/u, "")
        .slice(prefix.length)
        .trim(),
    );
    return {
      level,
      text: text || "无标题",
      from: from + prefix.length,
      ...(text === "" ? { anchorText: text } : {}),
    };
  }

  const firstLine = raw.split(/\r?\n/u, 1)[0] ?? "";
  const leadingSpace = /^[\t ]*/u.exec(firstLine)?.[0].length ?? 0;
  const underlineStart = raw.lastIndexOf("\n");
  const completeText =
    underlineStart > firstLine.length
      ? normalizeMarkdownHeadingBreaks(
          readContainerSource(
            state,
            tree,
            from,
            from + underlineStart,
            tree.resolve(from, 1),
          ).source.trim(),
        )
      : undefined;
  return {
    level,
    text: normalizeMarkdownHeadingBreaks(firstLine.trim()) || "无标题",
    from: from + leadingSpace,
    ...(completeText === undefined ? {} : { anchorText: completeText }),
  };
}

async function collectDocumentOutlineIncrementally(
  state: EditorState,
  tree: ReturnType<typeof syntaxTree>,
  isCurrent: () => boolean,
): Promise<readonly OutlineSourceItem[] | null> {
  const items: OutlineSourceItem[] = [];
  const cursor = tree.cursor();
  let sliceStartedAt = performance.now();

  while (true) {
    const item = outlineItemForNode(
      state,
      tree,
      cursor.name,
      cursor.from,
      cursor.to,
    );
    if (item !== null)
      items.push({
        ...item,
        documentHeading: cursor.node.parent?.name === "Document",
        sourceFrom: cursor.from,
        sourceTo: cursor.to,
      });

    if (performance.now() - sliceStartedAt >= 12) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      if (!isCurrent()) return null;
      sliceStartedAt = performance.now();
    }

    if (
      item === null &&
      !outlineLeafBlocks.has(cursor.name) &&
      cursor.firstChild()
    )
      continue;
    while (!cursor.nextSibling()) {
      if (!cursor.parent()) return items;
    }
  }
}

function createOutlineParseState(doc: string | Text, profile: MarkdownProfile) {
  // Share block decisions with the outline without retaining a complete inline
  // or fenced-language tree on the live editor state.
  return EditorState.create({
    doc,
    extensions: [
      withDocumentInformationSyntax(
        markdown({
          base: markdownLanguage,
          extensions: [
            coreMarkdownExtensions,
            ...(profile.features.blockMath ? [blockMathParser] : []),
            {
              parseInline: [
                {
                  name: "OutlineText",
                  before: "Escape",
                  parse(context) {
                    return context.end;
                  },
                },
              ],
            },
          ],
          addKeymap: false,
          completeHTMLTags: false,
          pasteURLAsLink: false,
        }),
        profile.features.frontMatter,
      ),
    ],
  });
}

async function parseOutline(
  state: EditorState,
  isCurrent: () => boolean,
): Promise<readonly OutlineSourceItem[] | null> {
  if (!isCurrent()) return null;
  let tree = ensureSyntaxTree(state, state.doc.length, 20);
  while (tree === null) {
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    if (!isCurrent()) return null;
    tree = ensureSyntaxTree(state, state.doc.length, 20);
  }
  if (!isCurrent()) return null;
  return collectDocumentOutlineIncrementally(state, tree, isCurrent);
}

function outlineHeadingLinks(
  state: EditorState,
  items: readonly OutlineSourceItem[],
  currentFragment?: string,
): readonly HeadingLinkTarget[] {
  const canonical = canonicalOutlineHeadings(items);
  const decoded = currentFragment
    ? decodeHeadingFragment(currentFragment)
    : null;
  const current = decoded
    ? resolveOutlineHeadingPosition(state, decoded, items, canonical)
    : null;
  return canonical.map(({ item, slug }) => ({
    ...outlineHeadingLink(item, slug),
    line: state.doc.lineAt(item.from).number,
    ...(item.from === current ? { current: true } : {}),
  }));
}

export async function readMarkdownHeadingLinks(
  text: string,
  profile: MarkdownProfile,
  stillWanted: () => boolean,
  currentFragment?: string,
): Promise<readonly HeadingLinkTarget[] | null> {
  if (!stillWanted()) return null;
  const state = createOutlineParseState(text, profile);
  const items = await parseOutline(state, stillWanted);
  return items !== null && stillWanted()
    ? outlineHeadingLinks(state, items, currentFragment)
    : null;
}

class OutlineTracker {
  private listener: OutlineListener | null = null;
  private timer: number | null = null;
  private generation = 0;
  private items: readonly OutlineSourceItem[] = [];
  private folds = emptyOutlineFolds;
  private collapsed: ReadonlySet<number> = new Set();
  private outlineDoc: Text | null = null;
  private publishedItems: readonly OutlineItem[] | null = null;
  private publishedCollapsed: ReadonlySet<number> | null = null;
  private current: OutlineItem | null = null;
  private readingAnchor: SourceScrollAnchor | null = null;

  constructor(private readonly view: EditorView) {}

  update(update: ViewUpdate) {
    if (update.docChanged || update.selectionSet) this.readingAnchor = null;
    if (update.docChanged && this.folds.size > 0)
      for (const transaction of update.transactions)
        if (transaction.docChanged)
          this.folds = mapOutlineFolds(this.folds, transaction);
    if (!this.listener) return;
    if (update.docChanged) this.schedule(180);
    else if (
      update.selectionSet ||
      update.focusChanged ||
      update.geometryChanged
    )
      this.measureLocation();
  }

  setListener(listener: OutlineListener | null) {
    this.listener = listener;
    this.generation++;
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = null;
    this.outlineDoc = null;
    this.items = [];
    this.publishedItems = null;
    this.publishedCollapsed = null;
    this.current = null;
    if (listener !== null) this.schedule(0);
  }

  setCollapsedItems(
    items: readonly OutlineItem[],
    update: (collapsed: ReadonlySet<number>) => ReadonlySet<number>,
  ) {
    if (!this.isCurrent(items)) return;
    const collapsed = update(this.collapsed);
    if (collapsed === this.collapsed) return;
    this.folds = outlineFoldsFor(this.items, collapsed);
    this.collapsed = collapsed;
    this.measureLocation();
  }

  isCurrent(items: readonly OutlineItem[]): boolean {
    return items === this.items && this.outlineDoc === this.view.state.doc;
  }

  currentItems(): readonly OutlineSourceItem[] | null {
    return this.isCurrent(this.items) ? this.items : null;
  }

  setReadingAnchor(anchor: SourceScrollAnchor | null) {
    if (!anchor && !this.readingAnchor) return;
    this.readingAnchor = anchor;
    this.measureLocation();
  }

  measureLocation() {
    if (this.listener && this.outlineDoc === this.view.state.doc)
      this.view.requestMeasure(this.locationMeasurement);
  }

  destroy() {
    this.setListener(null);
  }

  private readonly locationMeasurement = {
    key: this,
    read: () => {
      const { doc } = this.view.state;
      if (this.outlineDoc !== doc) return null;
      const position = this.items.length === 0 ? 0 : this.location();
      return {
        doc,
        items: this.items,
        current: outlineItemAt(this.items, doc, position),
        collapsed: this.collapsed,
      };
    },
    write: (
      value: {
        doc: Text;
        items: readonly OutlineItem[];
        current: OutlineItem | null;
        collapsed: ReadonlySet<number>;
      } | null,
    ) => {
      if (
        !value ||
        value.doc !== this.outlineDoc ||
        value.doc !== this.view.state.doc
      )
        return;
      if (
        this.publishedItems === value.items &&
        this.current === value.current &&
        this.publishedCollapsed === value.collapsed
      )
        return;
      this.publishedItems = value.items;
      this.current = value.current;
      this.publishedCollapsed = value.collapsed;
      this.listener?.(value.items, value.current, value.collapsed);
    },
  };

  private location(): number {
    const view = this.view;
    const { doc, selection } = view.state;
    const anchor = this.readingAnchor;
    if (anchor) {
      if (anchor.edge === "end") return doc.length;
      const line =
        anchor.line +
        Math.floor(
          Math.max(0, (anchor.endLine ?? anchor.line + 1) - anchor.line) *
            anchor.fraction,
        );
      return doc.line(Math.max(1, Math.min(line, doc.lines))).from;
    }
    const head = selection.main.head;
    const { scrollTop, scrollHeight, clientHeight } = view.scrollDOM;
    const top = Math.max(0, scrollTop - view.documentPadding.top);
    const line = view.lineBlockAt(head);
    if (
      clientHeight === 0 ||
      (line.top < top + clientHeight && line.bottom > top)
    )
      return head;
    if (scrollTop > 1 && scrollTop + clientHeight >= scrollHeight - 1)
      return doc.length;
    return view.lineBlockAtHeight(top + 1).from;
  }

  private schedule(delay: number) {
    const generation = ++this.generation;
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      this.timer = null;
      void this.refresh(generation);
    }, delay);
  }

  private async refresh(generation: number) {
    const state = this.view.state;
    // Keep the complete outline parse off the live editor state. Retaining a
    // 10 MiB syntax tree there makes each subsequent keystroke rebalance it.
    const outlineState = createOutlineParseState(
      state.doc,
      state.facet(editingMarkdownProfile),
    );
    let tree = ensureSyntaxTree(outlineState, outlineState.doc.length, 20);
    while (
      tree === null &&
      this.listener !== null &&
      generation === this.generation
    ) {
      await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
      if (this.view.state.doc !== state.doc) {
        this.schedule(180);
        return;
      }
      if (this.listener === null || generation !== this.generation) return;
      tree = ensureSyntaxTree(outlineState, outlineState.doc.length, 20);
    }

    if (tree === null) return;
    const isCurrent = () =>
      this.listener !== null &&
      generation === this.generation &&
      this.view.state.doc === state.doc;
    if (!isCurrent()) return;
    const items = await collectDocumentOutlineIncrementally(
      outlineState,
      tree,
      isCurrent,
    );
    if (items !== null && isCurrent()) {
      this.items = items;
      this.collapsed = resolveOutlineFolds(items, this.folds);
      this.folds = outlineFoldsFor(items, this.collapsed);
      this.outlineDoc = state.doc;
      this.measureLocation();
    }
  }
}

const outlineTrackerPlugin = ViewPlugin.fromClass(OutlineTracker);

class FormattingTracker {
  private listener: FormattingListener | null = null;
  private timer: number | null = null;
  private signature = "";
  constructor(private readonly view: EditorView) {}
  setListener(listener: FormattingListener | null) {
    this.listener = listener;
    this.signature = "";
    this.refresh();
  }
  update(update: ViewUpdate) {
    if (
      this.listener &&
      (update.docChanged ||
        update.selectionSet ||
        update.startState.field(typingStyleState, false) !==
          update.state.field(typingStyleState, false) ||
        update.startState.field(previewCellState, false) !==
          update.state.field(previewCellState, false) ||
        syntaxTree(update.startState) !== syntaxTree(update.state))
    ) {
      if (this.timer !== null) window.clearTimeout(this.timer);
      this.timer = window.setTimeout(() => {
        this.timer = null;
        this.refresh();
      }, 30);
    }
  }
  private refresh() {
    if (!this.listener) return;
    const state = this.view.state;
    const context = getMarkdownFormattingContext(
      state,
      state.field(previewCellState, false) ?? undefined,
    );
    // Toolbar feedback uses existing parser work. Activating a link can ask
    // the parser to complete the target using the normal navigation budget.
    const head = state.selection.main.head;
    const parsedTree = syntaxTreeAt(
      state,
      Math.min(state.doc.length, head + 1),
    );
    const target = markdownLinkAtPosition(state, head, true, parsedTree);
    const hasLinkDestination = usableLinkDestination(target?.source) !== null;
    const hasRemovableLink = removableLinkForSelection(state, target) !== null;
    const signature = JSON.stringify([
      context,
      hasLinkDestination,
      hasRemovableLink,
    ]);
    if (signature !== this.signature) {
      this.signature = signature;
      this.listener(context, hasLinkDestination, hasRemovableLink);
    }
  }
  destroy() {
    if (this.timer !== null) window.clearTimeout(this.timer);
  }
}
const formattingTrackerPlugin = ViewPlugin.fromClass(FormattingTracker);

class StatisticsTracker {
  private listener: StatisticsListener | null = null;
  private timer: number | null = null;
  private generation = 0;

  constructor(private readonly view: EditorView) {}

  update(update: ViewUpdate) {
    if (
      this.listener !== null &&
      (update.docChanged ||
        (update.selectionSet &&
          !update.startState.selection.eq(update.state.selection)))
    ) {
      this.schedule(update.docChanged ? 180 : 60);
    }
  }

  setListener(listener: StatisticsListener | null) {
    this.listener = listener;
    this.generation += 1;
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = null;
    if (listener !== null) this.schedule(0);
  }

  destroy() {
    this.generation += 1;
    if (this.timer !== null) window.clearTimeout(this.timer);
  }

  private schedule(delay: number) {
    this.generation += 1;
    const generation = this.generation;
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      this.timer = null;
      void this.refresh(generation);
    }, delay);
  }

  private async refresh(generation: number) {
    const state = this.view.state;
    const isCurrent = () =>
      generation === this.generation &&
      this.listener !== null &&
      state.doc === this.view.state.doc &&
      state.selection.eq(this.view.state.selection);
    const statistics = await calculateEditorStatistics(state, isCurrent);
    if (statistics !== null && isCurrent()) this.listener?.(statistics);
  }
}

const statisticsTrackerPlugin = ViewPlugin.fromClass(StatisticsTracker);

interface TableCellTarget {
  readonly anchor: number;
  readonly append?: {
    readonly from: number;
    readonly insert: string;
  };
}

interface TableCellRange {
  readonly from: number;
  readonly to: number;
  readonly anchor: number;
}

function isEscaped(text: string, index: number): boolean {
  let slashes = 0;
  for (let cursor = index - 1; cursor >= 0 && text[cursor] === "\\"; cursor--) {
    slashes++;
  }
  return slashes % 2 === 1;
}

function tableCellsOnLine(
  text: string,
  lineFrom: number,
): readonly TableCellRange[] {
  const delimiters: number[] = [];
  for (let index = 0; index < text.length; index++) {
    if (text[index] === "|" && !isEscaped(text, index)) delimiters.push(index);
  }
  if (delimiters.length === 0) return [];

  const boundaries = [
    ...(text.slice(0, delimiters[0]).trim() === "" ? [] : [-1]),
    ...delimiters,
    ...(text.slice((delimiters.at(-1) ?? -1) + 1).trim() === ""
      ? []
      : [text.length]),
  ];

  const cells: TableCellRange[] = [];
  for (let index = 0; index < boundaries.length - 1; index++) {
    const rawFrom = (boundaries[index] ?? -1) + 1;
    const rawTo = boundaries[index + 1] ?? text.length;
    let contentFrom = rawFrom;
    let contentTo = rawTo;
    while (contentFrom < contentTo && /[\t ]/u.test(text[contentFrom] ?? "")) {
      contentFrom++;
    }
    while (
      contentTo > contentFrom &&
      /[\t ]/u.test(text[contentTo - 1] ?? "")
    ) {
      contentTo--;
    }
    cells.push({
      from: lineFrom + rawFrom,
      to: lineFrom + rawTo,
      anchor:
        lineFrom +
        (contentFrom === contentTo
          ? rawFrom + Math.min(1, rawTo - rawFrom)
          : contentFrom),
    });
  }
  return cells;
}

function isTableDelimiterLine(text: string): boolean {
  return /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)+\|?\s*$/u.test(text);
}

/** Returns the next editable GFM table cell, including empty cells. */
export function getTableCellTarget(
  state: EditorState,
  position: number,
  direction: 1 | -1,
): TableCellTarget | null {
  // The language package keeps the visible region parsed. Avoid forcing a
  // full-document parse here—Tab must remain cheap in multi-megabyte files.
  const tree = syntaxTreeAt(state, position);
  let table = tree.resolve(position, -1);
  while (table.name !== "Table") {
    const parent = table.parent;
    if (parent === null) return null;
    table = parent;
  }

  const rowSource = (line: ReturnType<EditorState["doc"]["lineAt"]>) => {
    const body = Math.max(table.from, lineContentStart(state, line, tree));
    return {
      body,
      text: state.doc.sliceString(body, Math.min(table.to, line.to)),
    };
  };
  const rowCells = (line: ReturnType<EditorState["doc"]["lineAt"]>) => {
    const source = rowSource(line);
    return isTableDelimiterLine(source.text)
      ? []
      : tableCellsOnLine(source.text, source.body);
  };
  const line = state.doc.lineAt(position);
  const cells = rowCells(line);
  const currentIndex = cells.findIndex(
    ({ from, to }) => position >= from && position <= to,
  );
  if (currentIndex < 0) return null;
  const target = cells[currentIndex + direction];
  if (target !== undefined) return { anchor: target.anchor };

  // Most Tab presses stay in one row. Only visit neighboring rows when the
  // caret crosses a row boundary, skipping non-editable separator lines.
  const firstLine = state.doc.lineAt(table.from).number;
  const finalLine = state.doc.lineAt(Math.max(table.from, table.to - 1)).number;
  for (
    let number = line.number + direction;
    number >= firstLine && number <= finalLine;
    number += direction
  ) {
    const row = rowCells(state.doc.line(number));
    const adjacent = direction === 1 ? row[0] : row.at(-1);
    if (adjacent !== undefined) return { anchor: adjacent.anchor };
  }
  if (direction < 0) return null;

  const header = rowSource(state.doc.lineAt(table.from));
  const columnCount = tableCellsOnLine(header.text, header.body).length;
  if (columnCount === 0) return null;
  const continuation = containerBreakText(state, table, "line")?.slice(1) ?? "";
  const insert = `${state.lineBreak}${continuation}| ${Array.from({ length: columnCount }, () => "").join(" | ")} |`;
  return {
    anchor: table.to + continuation.length + 3,
    append: { from: table.to, insert },
  };
}

function moveTableCell(direction: 1 | -1) {
  return (view: EditorView): boolean => {
    if (view.state.readOnly || view.state.selection.ranges.length !== 1)
      return false;
    const selection = view.state.selection.main;
    if (!selection.empty) return false;
    const target = getTableCellTarget(view.state, selection.head, direction);
    if (target === null) {
      // Shift+Tab in the first cell must not dedent its Markdown container.
      return (
        direction < 0 &&
        getTableCellTarget(view.state, selection.head, 1) !== null
      );
    }
    view.dispatch({
      ...(target.append === undefined
        ? {}
        : { changes: target.append, annotations: isolateHistory.of("full") }),
      selection: { anchor: target.anchor },
      scrollIntoView: true,
      userEvent: "select.table-cell",
    });
    return true;
  };
}

export interface FocusBlockRange {
  readonly from: number;
  readonly to: number;
}

const focusBlockNames = new Set([
  "ATXHeading1",
  "ATXHeading2",
  "ATXHeading3",
  "ATXHeading4",
  "ATXHeading5",
  "ATXHeading6",
  "SetextHeading1",
  "SetextHeading2",
  "Paragraph",
  "Blockquote",
  "FencedCode",
  "CodeBlock",
  "Table",
  "ListItem",
]);

/** Derives the source block that remains emphasized in focus mode. */
export function getFocusBlockRange(
  state: EditorState,
  position: number,
): FocusBlockRange {
  const safePosition = Math.max(0, Math.min(position, state.doc.length));
  let node = syntaxTree(state).resolve(safePosition, -1);
  while (node.parent !== null) {
    if (focusBlockNames.has(node.name)) {
      return { from: node.from, to: node.to };
    }
    node = node.parent;
  }

  const line = state.doc.lineAt(safePosition);
  return { from: line.from, to: line.to };
}

const focusDimDecoration = Decoration.line({ class: "cm-focus-dimmed" });

function buildFocusDecorations(view: EditorViewType): DecorationSet {
  const activeBlocks = view.state.selection.ranges.map((range) => {
    const start = getFocusBlockRange(view.state, range.from);
    const end = getFocusBlockRange(
      view.state,
      range.empty ? range.to : Math.max(range.from, range.to - 1),
    );
    return {
      from: Math.min(start.from, end.from),
      to: Math.max(start.to, end.to),
    };
  });
  const decorations = [];
  let lastLineFrom = -1;

  for (const visible of view.visibleRanges) {
    let line = view.state.doc.lineAt(visible.from);
    const finalLine = view.state.doc.lineAt(visible.to).number;
    while (line.number <= finalLine) {
      const active = activeBlocks.some(
        (block) => line.to >= block.from && line.from <= block.to,
      );
      if (!active && line.from !== lastLineFrom) {
        decorations.push(focusDimDecoration.range(line.from));
      }
      lastLineFrom = line.from;
      if (line.number === view.state.doc.lines) break;
      line = view.state.doc.line(line.number + 1);
    }
  }

  return Decoration.set(decorations, true);
}

class FocusModeRenderer {
  decorations: DecorationSet;

  constructor(view: EditorViewType) {
    this.decorations = buildFocusDecorations(view);
  }

  update(update: ViewUpdate) {
    if (update.docChanged || update.selectionSet || update.viewportChanged) {
      this.decorations = buildFocusDecorations(update.view);
    }
  }
}

const focusModeExtension = [
  ViewPlugin.fromClass(FocusModeRenderer, {
    decorations: (renderer) => renderer.decorations,
  }),
  EditorView.baseTheme({
    "&.cm-focused .cm-line.cm-focus-dimmed": {
      opacity: "0.82",
      transition: "opacity 120ms ease",
    },
    "@media (prefers-reduced-motion: reduce)": {
      ".cm-line.cm-focus-dimmed": { transition: "none" },
    },
    "@media (prefers-contrast: more), (forced-colors: active)": {
      "&.cm-focused .cm-line.cm-focus-dimmed": { opacity: "1" },
    },
  }),
];

class TypewriterScroller {
  private frame: number | null = null;

  constructor(private readonly view: EditorViewType) {
    this.schedule();
  }

  update(update: ViewUpdate) {
    if ((update.docChanged || update.selectionSet) && !update.view.composing) {
      this.schedule();
    }
  }

  destroy() {
    if (this.frame !== null) cancelAnimationFrame(this.frame);
  }

  private schedule() {
    if (this.frame !== null) cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => {
      this.frame = null;
      this.view.requestMeasure({
        key: this,
        read: (view) => {
          const cursor = view.coordsAtPos(view.state.selection.main.head);
          if (cursor === null) {
            const block = view.lineBlockAt(view.state.selection.main.head);
            return {
              absolute:
                block.top + block.height / 2 - view.scrollDOM.clientHeight / 2,
              offset: 0,
            };
          }
          const scroller = view.scrollDOM.getBoundingClientRect();
          return {
            absolute: null,
            offset:
              (cursor.top + cursor.bottom) / 2 -
              (scroller.top + scroller.bottom) / 2,
          };
        },
        write: (measurement, view) => {
          if (measurement.absolute !== null) {
            view.scrollDOM.scrollTop = measurement.absolute;
          } else if (Math.abs(measurement.offset) > 1) {
            view.scrollDOM.scrollTop += measurement.offset;
          }
        },
      });
    });
  }
}

const typewriterModeExtension = ViewPlugin.fromClass(TypewriterScroller);

function restoreCanonicalNativeSelection(
  view: EditorViewType,
  native: Selection,
) {
  const main = view.state.selection.main;
  const side = main.empty ? main.assoc || 1 : undefined;
  const anchor = view.domAtPos(
    main.anchor,
    side ?? (main.anchor === main.from ? 1 : -1),
  );
  const head = view.domAtPos(
    main.head,
    side ?? (main.head === main.from ? 1 : -1),
  );
  if (
    view.contentDOM.contains(anchor.node) &&
    view.contentDOM.contains(head.node)
  )
    native.setBaseAndExtent(anchor.node, anchor.offset, head.node, head.offset);
}

class MissingNativeSelectionRecovery {
  private readonly document: Document;
  constructor(private readonly view: EditorViewType) {
    this.document = view.dom.ownerDocument;
    this.document.addEventListener("selectionchange", this.recover);
  }
  private readonly recover = () => {
    const view = this.view;
    if (
      !view.contentDOM.isConnected ||
      view.root.activeElement !== view.contentDOM ||
      view.composing
    )
      return;
    const native = this.document.getSelection();
    if (!native || native.rangeCount !== 0) return;
    const typing = view.state.field(typingStyleState, false);
    if (typing?.composing || typing?.ending) return;
    // A focused editor need not receive another focus event after preview DOM
    // detaches its range. Preserve real native ranges, including same-task
    // select-all; restore only an absent range from the canonical selection.
    restoreCanonicalNativeSelection(view, native);
  };
  destroy() {
    this.document.removeEventListener("selectionchange", this.recover);
  }
}

const markdownPairMarkers = new Set(["*", "_", "~", "`"]);

function isMarkdownCodePosition(state: EditorState, position: number): boolean {
  if (isLiteralBlockCaret(state, position)) return true;
  let node = syntaxTree(state).resolve(position, -1);
  while (true) {
    if (/Code|Fenced/u.test(node.name)) return true;
    if (node.parent === null) return false;
    node = node.parent;
  }
}

function isPairBoundary(character: string): boolean {
  return character === "" || /[\s([{>"']/u.test(character);
}

/** Builds one undoable transaction for Markdown marker pairing or wrapping. */
export function createMarkdownAutoPairTransaction(
  state: EditorState,
  marker: string,
): Transaction | null {
  if (!markdownPairMarkers.has(marker) || state.readOnly) return null;
  if (
    state.field(typingStyleState, false)?.intents.some((intent) => !intent.skip)
  )
    return null;

  const spec = state.changeByRange((range) => {
    if (isMarkdownCodePosition(state, range.head)) {
      return {
        changes: { from: range.from, to: range.to, insert: marker },
        range: EditorSelection.cursor(range.from + marker.length),
      };
    }

    if (!range.empty) {
      const pair = marker === "~" ? "~~" : marker;
      const selected = state.sliceDoc(range.from, range.to);
      const forward = range.anchor <= range.head;
      return {
        changes: {
          from: range.from,
          to: range.to,
          insert: `${pair}${selected}${pair}`,
        },
        range: forward
          ? EditorSelection.range(
              range.from + pair.length,
              range.to + pair.length,
            )
          : EditorSelection.range(
              range.to + pair.length,
              range.from + pair.length,
            ),
      };
    }

    const position = range.head;
    const previous = state.sliceDoc(Math.max(0, position - 1), position);
    const next = state.sliceDoc(position, position + 1);
    const beforePrevious = state.sliceDoc(
      Math.max(0, position - 2),
      Math.max(0, position - 1),
    );
    const afterNext = state.sliceDoc(position + 1, position + 2);
    if (
      previous === marker &&
      next === marker &&
      isPairBoundary(beforePrevious) &&
      (afterNext === "" || /[\s.,!?;:)}\]]/u.test(afterNext))
    ) {
      return {
        changes: {
          from: position - 1,
          to: position + 1,
          insert: marker.repeat(4),
        },
        range: EditorSelection.cursor(position + 1),
      };
    }
    if (next === marker) {
      return {
        range: EditorSelection.cursor(position + 1),
      };
    }

    return {
      changes: { from: position, insert: marker.repeat(2) },
      range: EditorSelection.cursor(position + 1),
    };
  });

  return state.update(spec, {
    annotations: Transaction.userEvent.of("input.markdown-pair"),
  });
}

function deleteMarkdownPair(view: EditorViewType): boolean {
  const tokens = ["**", "__", "~~", "`", "*", "_"] as const;
  let handled = true;
  const spec = view.state.changeByRange((range) => {
    if (!range.empty) {
      handled = false;
      return { range };
    }
    const token = tokens.find(
      (candidate) =>
        range.head >= candidate.length &&
        view.state.sliceDoc(range.head - candidate.length, range.head) ===
          candidate &&
        view.state.sliceDoc(range.head, range.head + candidate.length) ===
          candidate,
    );
    if (token === undefined) {
      handled = false;
      return { range };
    }
    return {
      changes: {
        from: range.head - token.length,
        to: range.head + token.length,
      },
      range: EditorSelection.cursor(range.head - token.length),
    };
  });
  if (!handled) return false;
  view.dispatch(
    view.state.update(spec, {
      annotations: Transaction.userEvent.of("delete.markdown-pair"),
    }),
  );
  return true;
}

const markdownAutoPairExtension = [
  markdownPairingEnabled.of(true),
  Prec.high(
    EditorView.inputHandler.of((view, _from, _to, text) => {
      if (view.composing || text.length !== 1) return false;
      const transaction = createMarkdownAutoPairTransaction(view.state, text);
      if (transaction === null) return false;
      view.dispatch(transaction);
      return true;
    }),
  ),
  Prec.high(keymap.of([{ key: "Backspace", run: deleteMarkdownPair }])),
];

function createEditorTheme(fontSize: number) {
  return EditorView.theme({
    "&": {
      height: "100%",
      color: "var(--editor-fg, #292722)",
      backgroundColor: "transparent",
      fontSize: `${fontSize}px`,
    },
    ".cm-scroller": {
      overflow: "auto",
      fontFamily:
        '"Cascadia Code", Consolas, "Microsoft YaHei UI", "Noto Sans SC", monospace',
      lineHeight: "var(--md-writing-line-height, 1.75)",
    },
    ".cm-content": {
      flex: "0 1 var(--md-writing-width, 820px)",
      width: "min(var(--md-writing-width, 820px), 100%)",
      minWidth: "0",
      minHeight: "100%",
      margin: "0 auto",
      padding: "48px clamp(20px, 5vw, 48px) 140px",
      caretColor: "var(--accent-strong, #9b5c39)",
    },
    ".cm-gutters": {
      color: "var(--text-faint, #aaa398)",
      backgroundColor: "transparent",
      border: "none",
    },
    ".cm-activeLine, .cm-activeLineGutter": {
      backgroundColor: "var(--active-line, #8d65480a)",
    },
    ".cm-selectionBackground, &.cm-focused .cm-selectionBackground": {
      backgroundColor: "var(--selection, #d9bca780) !important",
    },
    ".cm-code-keyword": {
      color: "var(--syntax-keyword, #8d3f55)",
      fontWeight: "650",
    },
    ".cm-code-string": { color: "var(--syntax-string, #537342)" },
    ".cm-code-literal": { color: "var(--syntax-literal, #87551f)" },
    ".cm-code-comment": {
      color: "var(--syntax-comment, #6d675d)",
      fontStyle: "italic",
    },
    ".cm-code-definition, .cm-code-function": {
      color: "var(--syntax-definition, #3e6680)",
    },
    "&.cm-focused": {
      outline: "none",
    },
  });
}

const autoIndentCodeOnShiftTab = Facet.define<boolean, boolean>({
  combine: (values) => values[0] ?? false,
});

function codeIndentationTransaction(
  changes: readonly ChangeSpec[],
  scrollIntoView = true,
): TransactionSpec {
  return {
    changes,
    annotations: isolateHistory.of("full"),
    userEvent: "input.format.code",
    scrollIntoView,
  };
}

function runSelectedCodeIndentation(view: EditorView): boolean {
  const { state } = view;
  if (!state.facet(autoIndentCodeOnShiftTab) || state.readOnly) return false;
  const typing = state.field(typingStyleState, false);
  if (view.composing || typing?.composing || typing?.ending) return true;
  const plan = prepareCodeIndentation(state, undefined, "selected-code");
  if (plan.status === "selection" || plan.status === "unsupported")
    return false;
  if (plan.status === "ready")
    view.dispatch(codeIndentationTransaction(plan.changes));
  return true;
}

function runManualCodeIndentation(direction: "indent" | "outdent") {
  return (view: EditorView): boolean => {
    const plan = prepareManualCodeIndentation(view.state, direction);
    if (!plan) return false;
    if (plan.changes) view.dispatch(plan);
    return true;
  };
}

export function createEditorPreferencesExtension(
  preferences: EditorPreferences,
): Extension {
  return [
    codeFenceDefaults.of({
      language: reusableCodeLanguage(preferences.defaultCodeLanguage),
      fromTyping: preferences.applyCodeLanguageToTypedFences === true,
    }),
    autoIndentCodeOnShiftTab.of(preferences.autoIndentCodeOnShiftTab === true),
    codeIndentWidthPreference.of(
      parseCodeIndentWidth(preferences.codeIndentWidth),
    ),
    copyMarkdownAsPlainText.of(preferences.copyMarkdownAsPlainText ?? false),
    createEditorTheme(preferences.fontSize),
    EditorView.cursorScrollMargin.of({
      x: 5,
      y: Math.max(5, Math.ceil(preferences.fontSize * 2)),
    }),
    ...(preferences.lineWrapping ? [EditorView.lineWrapping] : []),
    ...(preferences.showWhitespace
      ? [highlightWhitespace(), highlightTrailingWhitespace()]
      : []),
    ...(preferences.codeLineNumbers
      ? [EditorView.editorAttributes.of({ class: "cm-md-code-line-numbers" })]
      : []),
    ...(preferences.focusMode ? focusModeExtension : []),
    ...(preferences.typewriterMode ? [typewriterModeExtension] : []),
    ...(preferences.markdownAutoPair === false
      ? []
      : markdownAutoPairExtension),
    ...(preferences.emojiSuggestions === false ? [] : emojiCompletionExtension),
    preferences.spellcheckEnabled
      ? createSpellcheckExtension(
          preferences.spellcheckLanguage ?? "en-US",
          preferences.customWords,
          preferences.onAddCustomWord,
        )
      : spellcheckDisabledExtension,
  ];
}

function openSelectionMenu(
  view: EditorView,
  request: SourceEditorOptions["onSelectionContextMenu"],
  target: EventTarget | null,
  point?: { x: number; y: number },
): boolean {
  const typing = view.state.field(typingStyleState, false);
  if (
    !request ||
    !(target instanceof Element) ||
    !view.contentDOM.contains(target) ||
    target.closest("button, [data-md-image-from]") ||
    view.composing ||
    typing?.composing ||
    typing?.ending
  )
    return false;
  const inPreview = target.closest(".cm-md-table-preview") !== null;
  const preview = inPreview
    ? previewTableContextMenu(view, target, Boolean(point))
    : null;
  const state = view.state;
  const activeCell = state.field(previewCellState, false);
  const isCurrent = () =>
    view.state.doc === state.doc &&
    view.state.selection.eq(state.selection) &&
    view.state.field(previewCellState, false) === activeCell &&
    view.state.readOnly === state.readOnly &&
    view.state.facet(selectionInputEnabled) ===
      state.facet(selectionInputEnabled) &&
    !view.composing &&
    !view.state.field(typingStyleState, false)?.composing &&
    !view.state.field(typingStyleState, false)?.ending;
  if (inPreview) {
    if (!preview) return false;
    const rect = target.getBoundingClientRect();
    return request({
      x: point?.x ?? rect.left,
      y: point?.y ?? rect.bottom,
      hasSelection: false,
      table: preview,
      isCurrent: () => isCurrent() && !isPreviewTableComposing(view),
    });
  }
  const complexPreview = readComplexPreviewSource(state, target);
  if (complexPreview) {
    const rect = target.getBoundingClientRect();
    const { kind, source, displayMode } = complexPreview;
    return request({
      x: point?.x ?? rect.left,
      y: point?.y ?? rect.bottom,
      hasSelection: false,
      ...(kind === "katex"
        ? { formula: { source, displayMode } }
        : { diagramSource: source }),
      isCurrent,
    });
  }
  if (target.closest("input, textarea") || activeCell) return false;
  const position = point ? view.posAtCoords(point) : state.selection.main.head;
  if (position === null) return false;
  const hasSelection = state.selection.ranges.some(
    (range) =>
      !range.empty &&
      (!point || (range.from <= position && position <= range.to)),
  );
  const targetLink =
    !hasSelection || state.selection.ranges.length === 1
      ? markdownLinkAtPosition(state, position, true)
      : null;
  const main = state.selection.main;
  const menuLink =
    targetLink &&
    (!hasSelection ||
      (targetLink.from <= main.from && main.to <= targetLink.to))
      ? targetLink
      : null;
  const linkDestination = usableLinkDestination(menuLink?.source);
  const editTarget = editableLink(menuLink);
  const code = codeBlockAt(state, position);
  const pointedState =
    hasSelection || position === main.head
      ? state
      : state.update({ selection: { anchor: position }, filter: false }).state;
  const formula = readFormulaSource(pointedState);
  const diagramSource = code?.fenced ? readDiagramSource(pointedState) : null;
  const tableState =
    !state.readOnly && state.selection.ranges.length === 1
      ? state.update({ selection: { anchor: position }, filter: false }).state
      : null;
  const tablePosition = tableState ? findTablePosition(tableState, true) : null;
  let table: TableContextMenuActions | undefined;
  if (tableState && tablePosition && tablePosition.row >= -1) {
    const pointed = getTableEditAvailability(
      tableState.update({
        selection: { anchor: tablePosition.cellPosition },
        filter: false,
      }).state,
    );
    const selected = hasSelection ? getTableEditAvailability(state) : null;
    table = {
      availability: selected
        ? {
            ...pointed,
            ...Object.fromEntries(
              tableAlignmentCommands.map((command) => [
                command,
                selected[command] ?? false,
              ]),
            ),
          }
        : pointed,
      run: (command) =>
        runTableEdit(command)(
          view,
          hasSelection && isTableAlignmentCommand(command)
            ? undefined
            : tablePosition.cellPosition,
        ),
    };
  }
  if (
    !hasSelection &&
    !table &&
    !code &&
    !formula &&
    linkDestination === null &&
    (editTarget === null || state.readOnly)
  )
    return false;
  const cursor = point ? null : view.coordsAtPos(state.selection.main.head);
  const bounds =
    point || cursor ? null : view.contentDOM.getBoundingClientRect();
  return request({
    x: point?.x ?? cursor?.left ?? bounds!.left,
    y: point?.y ?? cursor?.bottom ?? bounds!.top,
    hasSelection,
    ...(linkDestination === null ? {} : { linkDestination }),
    ...(editTarget === null ? {} : { editableLink: editTarget }),
    ...(code === null
      ? {}
      : { code: { ...code, autoIndent: canAutoIndentCode(state, code) } }),
    ...(formula ? { formula } : {}),
    ...(diagramSource !== null ? { diagramSource } : {}),
    table,
    isCurrent,
  });
}

function offerLinkEditAtClick(
  view: EditorView,
  event: MouseEvent,
  onEdit: NonNullable<SourceEditorStateOptions["onEditLink"]>,
) {
  const state = view.state;
  const { main, ranges } = state.selection;
  const typing = state.field(typingStyleState, false);
  if (
    !state.facet(selectionInputEnabled) ||
    state.readOnly ||
    state.field(previewCellState, false) ||
    typing?.composing ||
    typing?.ending ||
    view.composing ||
    event.detail !== 1 ||
    event.altKey ||
    event.shiftKey ||
    ranges.length !== 1 ||
    !main.empty ||
    !(event.target instanceof Element) ||
    !view.contentDOM.contains(event.target) ||
    event.target.closest('input, textarea, button, [contenteditable="false"]')
  )
    return;
  const mark = event.target.closest(".cm-md-link");
  const from = mark ? view.posAtDOM(mark, 0) : main.head;
  const to = mark ? view.posAtDOM(mark, mark.childNodes.length) : main.head;
  const pointer = mark
    ? null
    : view.posAtCoords({ x: event.clientX, y: event.clientY });
  function linkEnclosingMark(position: number) {
    const target = editableLink(markdownLinkAtPosition(state, position));
    return target &&
      (from < to
        ? target.from <= from && to <= target.to
        : pointer !== null &&
          target.from <= pointer &&
          pointer <= target.to &&
          target.from < main.head &&
          main.head < target.to)
      ? target
      : null;
  }
  // The caret can be on a shared boundary between two adjacent links. The
  // rendered mark identifies which one the pointer actually hit.
  const target =
    linkEnclosingMark(main.head) ?? (from < to ? linkEnclosingMark(to) : null);
  if (!target) return;
  showLinkEditTooltip(view, main.head, () => onEdit(target));
}

function createState(
  options: SourceEditorStateOptions,
  renderingExtension: Extension,
  preferencesExtension: Extension = createEditorPreferencesExtension({
    fontSize: options.fontSize ?? 16,
    lineWrapping: options.lineWrapping ?? false,
    showWhitespace: options.showWhitespace,
    codeLineNumbers: options.codeLineNumbers,
    defaultCodeLanguage: options.defaultCodeLanguage,
    applyCodeLanguageToTypedFences: options.applyCodeLanguageToTypedFences,
    autoIndentCodeOnShiftTab: options.autoIndentCodeOnShiftTab,
    codeIndentWidth: options.codeIndentWidth,
    focusMode: options.focusMode ?? false,
    typewriterMode: options.typewriterMode ?? false,
    markdownAutoPair: options.markdownAutoPair ?? true,
    emojiSuggestions: options.emojiSuggestions,
    copyMarkdownAsPlainText: options.copyMarkdownAsPlainText ?? false,
    spellcheckEnabled: options.spellcheckEnabled ?? false,
    spellcheckLanguage: options.spellcheckLanguage ?? "en-US",
    customWords: options.customWords,
    onAddCustomWord: options.onAddCustomWord,
  }),
  onWordDeletion?: () => boolean,
  onViewUpdate?: (update: ViewUpdate) => void,
): EditorState {
  const readOnly = options.readOnly ?? false;

  return EditorState.create({
    doc: options.text,
    extensions: [
      basicSetup,
      ...(options.trackSavePoints
        ? [createSavedDocumentState(options.initiallyDirty)]
        : []),
      rootMathRangeIndex,
      footnoteNavigationState,
      searchExtension(),
      documentSearchScope,
      documentSearchTracker,
      editorMarkdown.of(
        createEditorMarkdown(options.markdownProfile ?? defaultMarkdownProfile),
      ),
      syntaxHighlighting(codeTokenHighlighter),
      indentUnit.of("\t"),
      codeBodySelection,
      preferencesExtension,
      EditorState.lineSeparator.of(options.lineSeparator ?? "\n"),
      EditorState.readOnly.of(readOnly),
      EditorState.phrases.of(searchPhrases),
      EditorView.editable.of(!readOnly),
      ...(options.placeholder ? [placeholder(options.placeholder)] : []),
      Prec.highest(
        EditorView.domEventHandlers({
          keydown(event, view) {
            if (
              event.repeat &&
              (event.ctrlKey || event.metaKey) &&
              !event.altKey &&
              !event.shiftKey &&
              event.key.toLowerCase() === "a" &&
              view.state.facet(selectionInputEnabled) &&
              view.state.field(codeBodySelection)
            )
              return true;
            if (
              event.key === "Tab" &&
              !event.altKey &&
              !event.ctrlKey &&
              !event.metaKey &&
              (event.isComposing ||
                event.keyCode === 229 ||
                view.composing ||
                view.state.field(typingStyleState, false)?.composing ||
                view.state.field(typingStyleState, false)?.ending)
            )
              return true;
            if (
              event.key !== "Enter" ||
              event.altKey ||
              event.ctrlKey ||
              event.metaKey ||
              event.shiftKey ||
              event.repeat ||
              event.isComposing ||
              event.keyCode === 229 ||
              view.composing ||
              view.state.field(typingStyleState, false)?.composing ||
              view.state.field(typingStyleState, false)?.ending
            )
              return false;
            const math = prepareTypedMathBlockEnter(view.state);
            if (math) {
              view.dispatch(math);
              return true;
            }
            if (
              !options.onUseCodeLanguage &&
              !view.state.facet(codeFenceDefaults).fromTyping
            )
              return false;
            const entering = prepareTypedCodeFenceEnter(view.state);
            if (entering?.recent) options.onUseCodeLanguage?.(entering.recent);
            if (!entering?.transaction) return false;
            view.dispatch(entering.transaction);
            return true;
          },
        }),
      ),
      renderingExtension,
      tablePreviewHistory,
      requestTableResize.of(options.onTableResize ?? null),
      requestCodeFenceInfo.of(options.onCodeFenceInfo ?? null),
      outlineTrackerPlugin,
      outlineSectionMoveHistory,
      statisticsTrackerPlugin,
      formattingTrackerPlugin,
      historyTrackerPlugin,
      createTypingStyleExtension(),
      ...(options.onEditLink ? linkEditTooltip : []),
      Prec.high(
        EditorView.domEventHandlers({
          keydown(event, view) {
            if (
              event.isComposing ||
              view.composing ||
              event.keyCode === 229 ||
              view.state.field(typingStyleState, false)?.composing ||
              !(event.ctrlKey || event.metaKey) ||
              !event.shiftKey ||
              event.altKey ||
              event.key.toLowerCase() !== "z"
            )
              return false;
            // A lowercase key with Shift can otherwise match the default
            // unshifted Undo binding before CodeMirror tries the redo chord.
            event.preventDefault();
            if (!view.state.readOnly) redo(view);
            return true;
          },
        }),
      ),
      Prec.high(
        keymap.of([
          {
            key: "Mod-a",
            run: (view) => {
              const { state } = view;
              if (
                !state.facet(selectionInputEnabled) ||
                state.field(previewCellState, false)
              )
                return false;
              const typing = state.field(typingStyleState, false);
              if (view.composing || typing?.composing || typing?.ending)
                return true;
              const selection = prepareCodeBodySelection(state, {
                kind: "keyboard",
              });
              if (!selection) return false;
              view.dispatch(selection);
              return true;
            },
          },
          { key: "Mod-]", run: runListIndent("indent") },
          { key: "Mod-[", run: runListIndent("outdent") },
        ]),
      ),
      Prec.high(
        EditorView.domEventHandlers({
          keydown(event, view) {
            if (onWordDeletion && matchWordDeletionShortcut(event)) {
              if (
                event.isComposing ||
                event.keyCode === 229 ||
                view.composing ||
                view.state.field(typingStyleState, false)?.composing ||
                view.state.field(typingStyleState, false)?.ending ||
                isPreviewTableComposing(view)
              )
                return false;
              event.preventDefault();
              if (!event.repeat) onWordDeletion();
              return true;
            }
            if (runTableKeyboardShortcut(view, event)) return true;
            const command = matchTableKeyboardShortcut(event);
            if (
              !command ||
              command === "deleteRow" ||
              event.isComposing ||
              event.keyCode === 229 ||
              view.composing ||
              view.state.field(typingStyleState, false)?.composing
            )
              return false;
            event.preventDefault();
            if (!event.repeat)
              runContextSelection(
                view,
                command === "selectRow" ? "line" : "scope",
              );
            return true;
          },
        }),
      ),
      keymap.of([
        { key: "Mod-b", run: runMarkdownFormat("bold") },
        { key: "Mod-i", run: runMarkdownFormat("italic") },
        { key: "Mod-u", run: runMarkdownFormat("underline") },
        { key: "Mod-\\", run: runMarkdownFormat("clearStyles") },
        { key: "Mod-k", run: runMarkdownFormat("link") },
        { key: "Mod-0", run: runMarkdownFormat("paragraph") },
        ...([1, 2, 3, 4, 5, 6] as const).map((level) => ({
          key: `Mod-${level}`,
          run: runMarkdownFormat(`heading${level}`),
        })),
        { key: "Tab", run: moveTableCell(1) },
        { key: "Shift-Tab", run: moveTableCell(-1) },
        { key: "Shift-Tab", run: runSelectedCodeIndentation },
        { key: "Tab", run: runManualCodeIndentation("indent") },
        { key: "Shift-Tab", run: runManualCodeIndentation("outdent") },
        { key: "Tab", run: runListIndent("indent") },
        { key: "Shift-Tab", run: runListIndent("outdent") },
        {
          key: "Tab",
          run: (view) => !view.state.readOnly && insertTab(view),
        },
        { key: "Shift-Tab", run: indentLess },
      ]),
      Prec.high(
        keymap.of([
          {
            key: "Mod-Enter",
            run: (view) =>
              runFinishMathBlock(view) ||
              navigateMarkdownFootnote(
                view,
                view.state.selection.main.head,
                false,
                focusPreviewCell,
              ) ||
              activateLinkAtPosition(
                view.state,
                view.state.selection.main.head,
                options.onLinkActivate,
              ),
          },
          {
            key: "Mod-Alt-Enter",
            run: (view) =>
              navigateMarkdownFootnote(
                view,
                view.state.selection.main.head,
                false,
                focusPreviewCell,
              ),
          },
        ]),
      ),
      ...(options.onSearchRequest === undefined
        ? []
        : [
            Prec.high(
              keymap.of([
                {
                  key: "Mod-f",
                  run: () => {
                    options.onSearchRequest?.();
                    return true;
                  },
                },
              ]),
            ),
          ]),
      EditorView.contentAttributes.of({
        "aria-label": "Markdown 源码编辑器",
        "aria-description":
          "混合模式 Enter 新建正文段落，Shift+Enter 换行；Tab 插入制表符或缩进，Shift+Tab 减少缩进；表格内切换单元格。先按 Esc 再按 Tab 可移出编辑区。",
        ...(readOnly ? { tabindex: "0" } : {}),
      }),
      ViewPlugin.fromClass(MissingNativeSelectionRecovery),
      EditorView.domEventObservers({
        focus: (_event, view) => {
          const expected = view.state.selection;
          const focusNative = view.dom.ownerDocument.getSelection();
          const initial = focusNative && {
            anchorNode: focusNative.anchorNode,
            anchorOffset: focusNative.anchorOffset,
            focusNode: focusNative.focusNode,
            focusOffset: focusNative.focusOffset,
            collapsed: focusNative.isCollapsed,
          };
          // Preview replacement can detach a blurred native selection. Let
          // native focus placement finish, then sync the canonical range
          // before its queued selectionchange can become an editor change.
          queueMicrotask(() => {
            if (
              !view.composing &&
              view.contentDOM.isConnected &&
              view.root.activeElement === view.contentDOM &&
              view.state.selection.eq(expected)
            ) {
              const native = view.dom.ownerDocument.getSelection();
              if (
                !native ||
                (native.anchorNode &&
                  !view.contentDOM.contains(native.anchorNode))
              )
                return;
              const unchanged =
                initial?.collapsed === native.isCollapsed &&
                native.anchorNode === initial.anchorNode &&
                native.anchorOffset === initial.anchorOffset &&
                native.focusNode === initial.focusNode &&
                native.focusOffset === initial.focusOffset;
              // Preserve native selections established after focus. A stale
              // unchanged range may be at a nonzero prefix after rendering.
              if (!unchanged && !native.isCollapsed) return;
              if (!unchanged && native.anchorNode) {
                if (
                  native.anchorOffset !== 0 ||
                  view.posAtDOM(native.anchorNode, native.anchorOffset) !== 0
                )
                  return;
                for (
                  let node = native.anchorNode;
                  node !== view.contentDOM;
                  node = node.parentNode!
                )
                  if (node.previousSibling || !node.parentNode) return;
              }
              // WebView can reset the native range after CodeMirror cached
              // its previous write. Use the public DOM mapping to refresh
              // the actual range without changing state or undo history.
              restoreCanonicalNativeSelection(view, native);
            }
          });
        },
      }),
      EditorView.domEventHandlers({
        keydown: (event, view) => {
          if (event.key === "Escape" && !event.isComposing && !view.composing)
            dismissLinkEditTooltip(view);
          if (
            event.defaultPrevented ||
            event.isComposing ||
            event.keyCode === 229 ||
            (event.key !== "ContextMenu" &&
              !(event.key === "F10" && event.shiftKey)) ||
            event.altKey ||
            event.ctrlKey ||
            event.metaKey ||
            !openSelectionMenu(
              view,
              options.onSelectionContextMenu,
              event.target,
            )
          )
            return false;
          event.preventDefault();
          return true;
        },
        contextmenu: (event, view) => {
          if (event.defaultPrevented || event.shiftKey) return false;
          const point = { x: event.clientX, y: event.clientY };
          if (options.onImageContextMenu) {
            const element =
              event.target instanceof Element
                ? event.target.closest<HTMLElement>("[data-md-image-from]")
                : null;
            const position =
              element === null
                ? view.posAtCoords(point)
                : Number(element.dataset.mdImageFrom);
            const target =
              position === null
                ? null
                : markdownImageAtPosition(view.state, position);
            if (target) {
              event.preventDefault();
              options.onImageContextMenu(target);
              return true;
            }
          }
          if (
            !openSelectionMenu(
              view,
              options.onSelectionContextMenu,
              event.target,
              point,
            )
          )
            return false;
          event.preventDefault();
          return true;
        },
        click: (event, view) => {
          if (event.button !== 0) return false;
          if (!event.ctrlKey && !event.metaKey) {
            if (options.onEditLink)
              offerLinkEditAtClick(view, event, options.onEditLink);
            return false;
          }
          // A Ctrl/Cmd drag can end over a link and emit a click. Keep the
          // selected text; ordinary modifier clicks leave an empty main range.
          if (!view.state.selection.main.empty) return false;
          const position = view.posAtCoords({
            x: event.clientX,
            y: event.clientY,
          });
          if (position === null) return false;
          const activated =
            navigateMarkdownFootnote(view, position, false, focusPreviewCell) ||
            activateLinkAtPosition(
              view.state,
              position,
              options.onLinkActivate,
            );
          if (activated) event.preventDefault();
          return activated;
        },
        paste: (event, view) => {
          if (view.state.readOnly || options.onImageFiles === undefined) {
            return false;
          }
          const files = supportedImageFiles(event.clipboardData?.files ?? null);
          if (files.length === 0) return false;
          event.preventDefault();
          options.onImageFiles(files);
          return true;
        },
        dragover: (event, view) => {
          if (view.state.readOnly || options.onImageFiles === undefined) {
            return false;
          }
          if (!hasSupportedImageTransfer(event.dataTransfer)) return false;
          event.preventDefault();
          return true;
        },
        drop: (event, view) => {
          if (view.state.readOnly || options.onImageFiles === undefined) {
            return false;
          }
          const files = supportedImageFiles(event.dataTransfer?.files ?? null);
          if (files.length === 0) return false;
          const position = view.posAtCoords({
            x: event.clientX,
            y: event.clientY,
          });
          if (position !== null) {
            view.dispatch({ selection: { anchor: position } });
          }
          event.preventDefault();
          options.onImageFiles(files);
          return true;
        },
      }),
      EditorView.updateListener.of((update) => {
        onViewUpdate?.(update);
        if (!update.docChanged) return;
        if (options.onDocumentChange !== undefined) {
          const length = update.state.doc.length;
          const tail = update.state.sliceDoc(Math.max(0, length - 1), length);
          options.onDocumentChange({
            length,
            hasFinalNewline: tail.endsWith("\n") || tail.endsWith("\r"),
            ...(getSourceSavePointStatus(update.state) === undefined
              ? {}
              : { atSavePoint: getSourceSavePointStatus(update.state) }),
          });
        }
        options.onTextChange?.(update.state.sliceDoc());
      }),
      markdownClipboard,
      options.isWorkspaceLinkAddress
        ? workspaceLinkAddressCheck.of(options.isWorkspaceLinkAddress)
        : [],
    ],
  });
}

function runFinishMathBlock(view: EditorView): boolean {
  const typing = view.state.field(typingStyleState, false);
  if (view.composing || typing?.composing || typing?.ending) return false;
  const transaction = prepareFinishMathBlock(view.state);
  if (!transaction) return false;
  view.dispatch(transaction);
  view.focus();
  return true;
}

function runContextSelection(
  view: EditorView,
  kind: ContextSelection,
): boolean {
  if (
    view.composing ||
    view.state.field(typingStyleState, false)?.composing ||
    isPreviewTableComposing(view)
  )
    return false;
  const table = selectTableContext(view, kind);
  if (!table) {
    const transaction = prepareContextSelection(view.state, kind);
    if (!transaction) return false;
    view.dispatch(transaction);
  }
  if (!focusPreviewCell(view)) view.focus();
  return true;
}

export function createSourceEditorState(
  options: SourceEditorStateOptions,
): EditorState {
  return createState(
    options,
    createEditorModeExtension(
      options.mode ?? "source",
      {},
      options.markdownProfile,
      options.resolveImageSource,
    ),
  );
}

export function createSourceEditor(options: SourceEditorOptions): SourceEditor {
  const rendering = new Compartment();
  const preferences = new Compartment();
  let mode = options.mode ?? "source";
  let profile = options.markdownProfile ?? defaultMarkdownProfile;
  const initialPreferences: EditorPreferences = {
    fontSize: options.fontSize ?? 16,
    lineWrapping: options.lineWrapping ?? false,
    showWhitespace: options.showWhitespace,
    codeLineNumbers: options.codeLineNumbers,
    defaultCodeLanguage: options.defaultCodeLanguage,
    applyCodeLanguageToTypedFences: options.applyCodeLanguageToTypedFences,
    autoIndentCodeOnShiftTab: options.autoIndentCodeOnShiftTab,
    codeIndentWidth: options.codeIndentWidth,
    focusMode: options.focusMode ?? false,
    typewriterMode: options.typewriterMode ?? false,
    markdownAutoPair: options.markdownAutoPair ?? true,
    emojiSuggestions: options.emojiSuggestions,
    copyMarkdownAsPlainText: options.copyMarkdownAsPlainText ?? false,
    spellcheckEnabled: options.spellcheckEnabled ?? false,
    spellcheckLanguage: options.spellcheckLanguage ?? "en-US",
    customWords: options.customWords,
    onAddCustomWord: options.onAddCustomWord,
  };
  let scrollListener:
    ((reason?: "input" | "layout" | "edit" | "reveal") => void) | null = null;
  let headingRequest = 0;
  let navigationOutline: readonly OutlineSourceItem[] | null = null;
  let navigationEpoch = 0;
  let selectionFromSearch = false;
  let contextSelectionRequest = 0;
  let destroyed = false;
  const linkLocations = new Set<(update: ViewUpdate) => void>();
  let scheduleResizeFocusMeasurement: () => void = () => undefined;
  const view = new EditorView({
    dispatchTransactions: (transactions, editorView) => {
      for (const transaction of transactions) {
        if (transaction.selection !== undefined)
          selectionFromSearch =
            transaction.isUserEvent("select.search") ||
            transaction.isUserEvent("input.replace");
      }
      if (
        transactions.some(
          (tr) =>
            tr.docChanged || tr.selection !== undefined || tr.reconfigured,
        )
      )
        navigationEpoch++;
      dispatchEditorTransactions(transactions, editorView);
      for (const transaction of transactions) {
        const language =
          transaction.docChanged &&
          transaction.annotation(usedCodeFenceLanguage);
        if (language) options.onUseCodeLanguage?.(language);
      }
      if (
        editorView.hasFocus &&
        transactions.some(
          (transaction) =>
            transaction.docChanged ||
            transaction.isUserEvent("select.table-cell"),
        )
      )
        scrollListener?.("edit");
    },
    parent: options.parent,
    state: createState(
      options,
      rendering.of(
        createEditorModeExtension(
          mode,
          options.complexRenderers,
          profile,
          options.resolveImageSource,
        ),
      ),
      preferences.of(createEditorPreferencesExtension(initialPreferences)),
      () => deleteWord(),
      (update) => {
        if (update.docChanged)
          for (const mapLocation of linkLocations) mapLocation(update);
        if (
          update.docChanged ||
          update.transactions.some((transaction) => transaction.reconfigured)
        )
          navigationOutline = null;
        if (
          update.docChanged ||
          update.selectionSet ||
          update.focusChanged ||
          update.geometryChanged
        )
          scheduleResizeFocusMeasurement();
      },
    ),
  });
  // Widgets handle their own input outside CodeMirror's text surface.
  const previewContextMenu = (event: MouseEvent | KeyboardEvent) => {
    if (
      event.defaultPrevented ||
      !(event.target instanceof Element) ||
      !event.target.closest(".cm-md-table-preview, [data-md-complex-widget]")
    )
      return;
    const pointer = event instanceof MouseEvent;
    if (
      pointer
        ? event.shiftKey
        : event.isComposing ||
          event.keyCode === 229 ||
          event.altKey ||
          event.ctrlKey ||
          event.metaKey ||
          (event.key !== "ContextMenu" &&
            !(event.key === "F10" && event.shiftKey))
    )
      return;
    if (
      openSelectionMenu(
        view,
        options.onSelectionContextMenu,
        event.target,
        pointer ? { x: event.clientX, y: event.clientY } : undefined,
      )
    ) {
      event.preventDefault();
      event.stopPropagation();
    }
  };
  if (options.onSelectionContextMenu) {
    view.dom.addEventListener("contextmenu", previewContextMenu, true);
    view.dom.addEventListener("keydown", previewContextMenu, true);
  }
  async function readNavigationOutline(
    state: EditorState,
    isCurrent: () => boolean,
  ): Promise<readonly OutlineSourceItem[] | null> {
    const cached =
      view.plugin(outlineTrackerPlugin)?.currentItems() ?? navigationOutline;
    if (cached !== null) return cached;
    const outlineState = syntaxTreeAvailable(state, state.doc.length)
      ? state
      : createOutlineParseState(state.doc, state.facet(editingMarkdownProfile));
    const items = await parseOutline(outlineState, isCurrent);
    if (items === null || !isCurrent()) return null;
    navigationOutline = items;
    return items;
  }

  function editLink(
    target: MarkdownLinkTarget,
    label: string,
    source: string,
    remove?: boolean,
  ) {
    const transaction = createMarkdownLinkEdit(
      view.state,
      target,
      label,
      source,
      remove,
    );
    if (!transaction) return false;
    view.dispatch(transaction);
    if (!focusPreviewCell(view)) view.focus();
    return true;
  }

  async function editLinkToHeading(
    target: MarkdownLinkTarget,
    label: string,
    heading: HeadingLinkTarget,
    stillWanted: () => boolean,
    source = heading.fragment,
  ): ReturnType<SourceEditor["editLinkToHeading"]> {
    const state = view.state;
    const isCurrent = () =>
      !destroyed &&
      !options.parent.hidden &&
      !view.state.readOnly &&
      view.state.doc === state.doc &&
      view.state.facet(editingMarkdownProfile) ===
        state.facet(editingMarkdownProfile) &&
      stillWanted();
    if (!isCurrent()) return "cancelled";
    const spec = createMarkdownLinkEdit(state, target, label, source);
    if (!spec) return "unavailable";
    if (heading.line < 1 || heading.line > state.doc.lines) return "missing";
    const draft = state.update(spec);
    let destination = source;
    if (draft.docChanged) {
      // Follow the selected title's source line through the proposed edit. A
      // changed title can also claim a name previously used by another heading.
      const previousLine = state.doc.line(heading.line).from;
      const draftState = createOutlineParseState(
        draft.newDoc,
        state.facet(editingMarkdownProfile),
      );
      const items = await parseOutline(draftState, isCurrent);
      if (items === null || !isCurrent()) return "cancelled";
      const draftLine = draft.newDoc.lineAt(
        draft.changes.mapPos(previousLine, -1),
      ).number;
      const canonical = canonicalOutlineHeadings(items);
      const rebased = canonical.find(
        ({ item }) => draft.newDoc.lineAt(item.from).number === draftLine,
      );
      if (!rebased) return "missing";
      const anchorIndex = source.indexOf("#");
      const previousFragment =
        anchorIndex < 0
          ? null
          : decodeHeadingFragment(source.slice(anchorIndex));
      if (
        !previousFragment ||
        resolveOutlineHeadingPosition(
          draftState,
          previousFragment,
          items,
          canonical,
        ) !== rebased.item.from
      )
        destination =
          source.slice(0, Math.max(0, anchorIndex)) +
          outlineHeadingLink(rebased.item, rebased.slug).fragment;
    }
    return editLink(target, label, destination) ? "applied" : "unavailable";
  }

  async function readHeadingLinks(
    stillWanted: () => boolean,
    currentFragment?: string,
  ) {
    const state = view.state;
    const isCurrent = () =>
      !destroyed &&
      !options.parent.hidden &&
      view.state.doc === state.doc &&
      view.state.facet(editingMarkdownProfile) ===
        state.facet(editingMarkdownProfile) &&
      stillWanted();
    if (!isCurrent()) return null;
    const items = await readNavigationOutline(state, isCurrent);
    if (items === null || !isCurrent()) return null;
    return outlineHeadingLinks(state, items, currentFragment);
  }

  async function navigateHeading(
    target: string | -1 | 1,
    stillWanted: () => boolean = () => true,
  ): Promise<"revealed" | "missing" | "cancelled"> {
    const request = ++headingRequest;
    const state = view.state;
    const epoch = navigationEpoch;
    const focused = view.dom.ownerDocument.activeElement;
    const isCurrent = () =>
      !destroyed &&
      request === headingRequest &&
      epoch === navigationEpoch &&
      view.state.doc === state.doc &&
      view.dom.ownerDocument.activeElement === focused &&
      !isComposing() &&
      !options.parent.hidden &&
      stillWanted();
    if (!isCurrent()) return "cancelled";
    let decoded: string | undefined;
    if (typeof target === "string") {
      try {
        decoded = decodeURIComponent(target.replace(/^#/, ""));
      } catch {
        return "missing";
      }
    }

    let position: number | null = 0;
    if (decoded !== "") {
      const items = await readNavigationOutline(state, isCurrent);
      if (items === null || !isCurrent()) return "cancelled";
      position =
        typeof target === "string"
          ? headingPositionForFragment(state, target, items)
          : (adjacentOutlineItem(
              items,
              state.doc,
              state.selection.main.head,
              target,
            )?.from ?? null);
    }
    if (!isCurrent()) return "cancelled";
    if (position === null) return "missing";
    cancelAnchor();
    view.dispatch({
      selection: { anchor: position },
      scrollIntoView: true,
      userEvent:
        typeof target === "string" ? "select.link-heading" : "select.outline",
    });
    view.focus();
    return "revealed";
  }
  async function selectSection(
    outlineFrom?: number,
    stillWanted = () => true,
  ): Promise<"selected" | "missing" | "cancelled"> {
    if (destroyed || isComposing() || options.parent.hidden) return "cancelled";
    syncPreviewCellSelection(view);
    if (!focusPreviewCell(view)) view.focus();
    cancelAnchor();
    const request = ++headingRequest;
    contextSelectionRequest++;
    const state = view.state;
    const epoch = ++navigationEpoch;
    const focused = view.dom.ownerDocument.activeElement;
    const isCurrent = () =>
      !destroyed &&
      request === headingRequest &&
      epoch === navigationEpoch &&
      view.state.doc === state.doc &&
      view.state.selection.eq(state.selection) &&
      view.dom.ownerDocument.activeElement === focused &&
      !isComposing() &&
      !options.parent.hidden &&
      stillWanted();
    const items = await readNavigationOutline(state, isCurrent);
    if (items === null || !isCurrent()) return "cancelled";
    const main = state.selection.main;
    const section = outlineSectionRange(
      items,
      state.doc,
      outlineFrom ?? main.from,
      outlineFrom !== undefined,
    );
    if (!section) return "missing";
    cancelAnchor();
    scrollListener?.("reveal");
    view.dispatch({
      selection:
        outlineFrom !== undefined || main.empty || main.anchor > main.head
          ? EditorSelection.range(section.to, section.from)
          : EditorSelection.range(section.from, section.to),
      effects: EditorView.scrollIntoView(section.from, { y: "nearest" }),
      userEvent: "select.section",
    });
    view.focus();
    return "selected";
  }
  function deleteWord(stillWanted = () => true): boolean {
    return runRangeEdit("word", stillWanted);
  }
  function isComposing(): boolean {
    const typing = view.state.field(typingStyleState, false);
    return (
      view.composing ||
      Boolean(typing?.composing || typing?.ending) ||
      isPreviewTableComposing(view)
    );
  }
  function deleteBlock(stillWanted = () => true): boolean {
    return runRangeEdit("block", stillWanted);
  }
  function deleteStyleScope(
    stillWanted = () => true,
    onNoScope?: () => void,
  ): boolean {
    return runRangeEdit("style", stillWanted, onNoScope);
  }
  function deleteSentenceOrLine(
    stillWanted = () => true,
    onNoScope?: () => void,
  ): boolean {
    return runRangeEdit("sentenceOrLine", stillWanted, onNoScope);
  }
  function moveBlock(
    direction: BlockMoveDirection,
    stillWanted = () => true,
    onUnavailable?: () => void,
    listOnly = false,
  ): boolean {
    return runRangeEdit(
      direction === -1 ? "moveUp" : "moveDown",
      stillWanted,
      onUnavailable,
      undefined,
      listOnly,
    );
  }
  function moveSection(
    direction: BlockMoveDirection,
    stillWanted = () => true,
    onUnavailable?: () => void,
    outlineFrom?: number,
  ): boolean {
    const heading =
      outlineFrom === undefined
        ? undefined
        : view
            .plugin(outlineTrackerPlugin)
            ?.currentItems()
            ?.find(({ from }) => from === outlineFrom);
    if (outlineFrom !== undefined && !heading?.documentHeading) return false;
    return runRangeEdit(
      direction === -1 ? "moveSectionUp" : "moveSectionDown",
      stillWanted,
      onUnavailable,
      heading?.sourceFrom,
    );
  }
  async function placeSection(
    items: readonly OutlineItem[],
    from: number,
    target: number,
    side: SectionPlacementSide,
    stillWanted: () => boolean,
  ): ReturnType<SourceEditor["placeSection"]> {
    const tracker = view.plugin(outlineTrackerPlugin);
    if (
      destroyed ||
      view.state.readOnly ||
      isComposing() ||
      view.state.field(previewCellState, false)?.selecting ||
      !tracker?.isCurrent(items)
    )
      return "unavailable";
    const headings = tracker.currentItems();
    const source = headings?.find((item) => item.from === from);
    const destination = headings?.find((item) => item.from === target);
    if (!source?.documentHeading || !destination?.documentHeading)
      return "unavailable";
    syncPreviewCellSelection(view);
    const state = view.state;
    const request = ++headingRequest;
    const contextRequest = ++contextSelectionRequest;
    const epoch = ++navigationEpoch;
    const isCurrent = () =>
      !destroyed &&
      !view.state.readOnly &&
      !options.parent.hidden &&
      request === headingRequest &&
      contextRequest === contextSelectionRequest &&
      epoch === navigationEpoch &&
      view.state.doc === state.doc &&
      view.state.selection.eq(state.selection) &&
      !isComposing() &&
      stillWanted();
    while (isCurrent()) {
      const plan = prepareSectionPlacement(
        state,
        source.sourceFrom,
        destination.sourceFrom,
        side,
      );
      if (plan.status === "none") return "unavailable";
      if (plan.status === "ready") {
        cancelAnchor();
        applyCurrentWordDeletion(view, plan);
        return "applied";
      }
      await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
    }
    return "cancelled";
  }
  function runRangeEdit(
    kind:
      | "word"
      | "block"
      | "style"
      | "sentenceOrLine"
      | "moveUp"
      | "moveDown"
      | "moveSectionUp"
      | "moveSectionDown"
      | "duplicateBlock",
    stillWanted: () => boolean,
    onUnavailable?: () => void,
    headingSource?: number,
    listOnly = false,
  ): boolean {
    const prepare = {
      word: prepareCurrentWordDeletion,
      block: prepareCurrentBlockDeletion,
      style: prepareStyleScopeDeletion,
      sentenceOrLine: prepareSentenceLineDeletion,
      moveUp: (state: EditorState) => prepareBlockMove(state, -1, listOnly),
      moveDown: (state: EditorState) => prepareBlockMove(state, 1, listOnly),
      moveSectionUp: (state: EditorState) =>
        prepareSectionMove(state, -1, headingSource),
      moveSectionDown: (state: EditorState) =>
        prepareSectionMove(state, 1, headingSource),
      duplicateBlock: (state: EditorState) =>
        prepareBlockDuplicate(state, listOnly),
    }[kind];
    if (
      destroyed ||
      view.state.readOnly ||
      isComposing() ||
      (kind !== "block" && view.state.field(previewCellState, false)?.selecting)
    )
      return false;
    syncPreviewCellSelection(view);
    const request = ++headingRequest;
    navigationEpoch++;
    const contextRequest = ++contextSelectionRequest;
    cancelAnchor();
    if (headingSource === undefined) scrollListener?.("reveal");
    if (!focusPreviewCell(view)) view.focus();
    const tableCommand: TableEditCommand | undefined =
      kind === "moveUp"
        ? "moveRowUp"
        : kind === "moveDown"
          ? "moveRowDown"
          : kind === "duplicateBlock"
            ? "duplicateRow"
            : kind === "sentenceOrLine" && view.state.selection.main.empty
              ? "deleteRow"
              : undefined;
    if (
      !listOnly &&
      tableCommand &&
      view.state.field(previewCellState, false)
    ) {
      const edited = editPreviewTable(view, tableCommand);
      if (!edited) onUnavailable?.();
      return edited;
    }
    const state = view.state,
      epoch = navigationEpoch,
      requestMode = mode;
    const focused = view.dom.ownerDocument.activeElement;
    const isCurrent = () =>
      !destroyed &&
      !view.state.readOnly &&
      request === headingRequest &&
      contextRequest === contextSelectionRequest &&
      epoch === navigationEpoch &&
      requestMode === mode &&
      view.state.doc === state.doc &&
      view.state.selection.eq(state.selection) &&
      view.dom.ownerDocument.activeElement === focused &&
      !isComposing() &&
      !options.parent.hidden &&
      stillWanted();
    const finish = (plan: ReturnType<typeof prepareCurrentWordDeletion>) => {
      if (plan.status === "ready") {
        cancelAnchor();
        if (headingSource === undefined) scrollListener?.("reveal");
        applyCurrentWordDeletion(view, plan);
      } else onUnavailable?.();
      if (!focusPreviewCell(view)) view.focus();
    };
    const plan = prepare(state);
    if (plan.status !== "pending") finish(plan);
    else
      void (async () => {
        for (;;) {
          await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
          if (!isCurrent()) return;
          const next = prepare(state);
          if (next.status === "pending") continue;
          if (isCurrent()) finish(next);
          return;
        }
      })();
    return true;
  }
  async function withClipboardRead<T>(
    read: () => Promise<T>,
    apply: (value: T) => ClipboardActionResult,
    stillWanted = () => true,
  ): Promise<ClipboardActionResult> {
    if (
      destroyed ||
      view.state.readOnly ||
      isComposing() ||
      options.parent.hidden ||
      !stillWanted()
    )
      return "cancelled";
    syncPreviewCellSelection(view);
    if (!focusPreviewCell(view)) view.focus();
    const focused = view.root.activeElement;
    if (!view.dom.contains(focused)) return "unavailable";
    const request = ++contextSelectionRequest;
    const epoch = navigationEpoch;
    let focusMoved = false;
    const onFocusOut = () => {
      focusMoved = true;
    };
    const isCurrent = () =>
      !destroyed &&
      !focusMoved &&
      view.root.activeElement === focused &&
      request === contextSelectionRequest &&
      epoch === navigationEpoch &&
      !view.state.readOnly &&
      !isComposing() &&
      !options.parent.hidden &&
      stillWanted();
    view.dom.addEventListener("focusout", onFocusOut);
    let value: T;
    try {
      value = await read();
    } catch {
      return isCurrent() ? "failed" : "cancelled";
    } finally {
      view.dom.removeEventListener("focusout", onFocusOut);
    }
    return isCurrent() ? apply(value) : "cancelled";
  }
  function revealClipboardEdit() {
    headingRequest++;
    cancelAnchor();
    scrollListener?.("reveal");
  }
  function applyPlainText(value: string): ClipboardActionResult {
    if (value === "") return "empty";
    revealClipboardEdit();
    if (mode === "hybrid" && view.state.field(previewCellState, false))
      return pastePlainPreviewTableText(view, value)
        ? "applied"
        : "unavailable";
    insertClipboardText(view, value);
    return "applied";
  }
  view.scrollDOM.tabIndex = 0;
  view.scrollDOM.setAttribute("role", "region");
  view.scrollDOM.setAttribute("aria-label", "文档滚动区域");
  let scrollWidth = view.scrollDOM.clientWidth;
  let scrollHeight = view.scrollDOM.clientHeight;
  let visibleResizeFocus: { active: Element; epoch: number } | null = null;
  const onScroll = () => {
    view.plugin(outlineTrackerPlugin)?.measureLocation();
    if (updateScrollLayout()) return;
    scheduleResizeFocusMeasurement();
    scrollListener?.();
  };
  view.scrollDOM.addEventListener("scroll", onScroll, { passive: true });
  const onNavigation = (event: KeyboardEvent) => {
    if (
      event.isComposing ||
      !(
        ((event.ctrlKey || event.metaKey) &&
          (event.key === "Home" || event.key === "End")) ||
        (event.metaKey &&
          (event.key === "ArrowUp" || event.key === "ArrowDown"))
      )
    )
      return;
    cancelAnchor();
    scrollListener?.("input");
  };
  view.contentDOM.addEventListener("keydown", onNavigation);

  const anchorAtTop = (top: number): SourceScrollAnchor => {
    // Block positions exclude document padding. Read current geometry first.
    view.lineBlockAtHeight(0);
    const padding = view.documentPadding.top;
    const documentTop = Math.max(0, top - padding);
    // A shared boundary belongs to the following line. Scroll positions can
    // round that boundary down by a device pixel, as in the preview mapping.
    const block = view.lineBlockAtHeight(documentTop + 1);
    const atStart = top <= padding + 1;
    const atEnd =
      padding + view.lineBlockAt(view.state.doc.length).bottom <=
      top + view.scrollDOM.clientHeight + 1;
    if (
      atEnd &&
      (!atStart ||
        (view.state.doc.length > 0 &&
          view.state.selection.main.head === view.state.doc.length))
    )
      return {
        line: view.state.doc.lineAt(block.from).number,
        fraction: Math.max(
          0,
          Math.min(1, (documentTop - block.top) / Math.max(1, block.height)),
        ),
        edge: "end",
      };
    if (atStart) return { line: 1, fraction: 0, edge: "start" };
    return {
      line: view.state.doc.lineAt(block.from).number,
      fraction: Math.max(
        0,
        Math.min(1, (documentTop - block.top) / Math.max(1, block.height)),
      ),
    };
  };
  const getScrollAnchor: SourceEditor["getScrollAnchor"] = (range) => {
    const anchor = anchorAtTop(view.scrollDOM.scrollTop);
    if (range === undefined || anchor.edge !== undefined) return anchor;
    const document = view.state.doc;
    const first = document.line(
      Math.max(1, Math.min(document.lines, Math.round(range.line))),
    );
    const last = document.line(
      Math.max(
        first.number,
        Math.min(document.lines, Math.round(range.endLine) - 1),
      ),
    );
    const startBlock = view.lineBlockAt(first.from);
    const endBlock = view.lineBlockAt(last.from);
    const top = Math.max(
      0,
      view.scrollDOM.scrollTop - view.documentPadding.top,
    );
    return {
      line: first.number,
      endLine: last.number + 1,
      fraction: Math.max(
        0,
        Math.min(
          1,
          (top - startBlock.top) /
            Math.max(1, endBlock.bottom - startBlock.top),
        ),
      ),
    };
  };

  function captureLinkLocation({
    preview,
    source: sourceAnchor,
    revealSelection = false,
  }: SourceLinkLocationOptions = {}) {
    const doc = view.state.doc;
    const track = (anchor: SourceScrollAnchor) => {
      const line = Math.max(1, Math.min(doc.lines, Math.round(anchor.line)));
      const end =
        anchor.endLine === undefined
          ? undefined
          : doc.line(
              Math.min(
                doc.lines,
                Math.max(line, Math.round(anchor.endLine) - 1),
              ),
            ).from;
      return { anchor, from: doc.line(line).from, end };
    };
    const source = track(sourceAnchor ?? getScrollAnchor());
    const reading = preview === undefined ? undefined : track(preview);
    const tracked = reading ? [source, reading] : [source];
    let selection = view.state.selection;
    let changed = false;
    const mapLocation = ({ changes }: ViewUpdate) => {
      changed = true;
      selection = selection.map(changes);
      for (const point of tracked) {
        point.from = changes.mapPos(point.from, 1);
        if (point.end !== undefined) point.end = changes.mapPos(point.end, 1);
      }
    };
    linkLocations.add(mapLocation);
    const resolve = (point: typeof source): SourceScrollAnchor => {
      const current = view.state.doc;
      return {
        ...point.anchor,
        edge: changed ? undefined : point.anchor.edge,
        line: current.lineAt(point.from).number,
        endLine:
          point.end === undefined
            ? undefined
            : current.lineAt(point.end).number + 1,
      };
    };
    return {
      restore: () => {
        if (destroyed || !linkLocations.has(mapLocation)) return undefined;
        cancelAnchor();
        view.dispatch({
          selection,
          scrollIntoView: revealSelection,
          annotations: Transaction.addToHistory.of(false),
        });
        if (!focusPreviewCell(view)) view.focus();
        if (!revealSelection) scrollToAnchor(resolve(source));
        return reading === undefined ? undefined : resolve(reading);
      },
      dispose: () => {
        linkLocations.delete(mapLocation);
      },
    };
  }
  let anchorAnimation = 0;
  let anchorGeneration = 0;
  let anchorPending = false;
  let finishAnchor:
    ((actual: SourceScrollAnchor, cancelled?: boolean) => void) | undefined;
  const cancelAnchor = () => {
    if (!anchorPending) return;
    anchorPending = false;
    anchorGeneration++;
    cancelAnimationFrame(anchorAnimation);
    const finish = finishAnchor;
    finishAnchor = undefined;
    finish?.(getScrollAnchor(), true);
  };
  const intentEvents = [
    "wheel",
    "pointerdown",
    "touchstart",
    "keydown",
    "beforeinput",
    "paste",
  ] as const;
  const onScrollIntent = (event: Event) => {
    contextSelectionRequest++;
    cancelAnchor();
    view.plugin(outlineTrackerPlugin)?.setReadingAnchor(null);
    if (
      event.type === "wheel" ||
      event.type === "pointerdown" ||
      event.type === "touchstart"
    ) {
      visibleResizeFocus = null;
      scheduleResizeFocusMeasurement();
    }
    if (
      event.type === "wheel" ||
      event.type === "pointerdown" ||
      event.type === "touchstart" ||
      (event.type === "keydown" &&
        !(event as KeyboardEvent).isComposing &&
        ["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End"].includes(
          (event as KeyboardEvent).key,
        ))
    )
      scrollListener?.("input");
  };
  for (const event of intentEvents)
    view.scrollDOM.addEventListener(event, onScrollIntent, { passive: true });
  const scrollToAnchor = (
    anchor: SourceScrollAnchor,
    onSettled?: (actual: SourceScrollAnchor, cancelled?: boolean) => void,
  ) => {
    cancelAnimationFrame(anchorAnimation);
    const generation = ++anchorGeneration;
    const document = view.state.doc;
    const left = view.scrollDOM.scrollLeft;
    anchorPending = true;
    finishAnchor = onSettled;
    const line = document.line(
      Math.max(1, Math.min(document.lines, Math.round(anchor.line))),
    );
    const endLine = document.line(
      Math.max(
        line.number,
        Math.min(
          document.lines,
          Math.round(anchor.endLine ?? line.number + 1) - 1,
        ),
      ),
    );
    // Realize the target viewport before refining its fractional block offset.
    // A direct jump alone is adjusted again when wrapped lines are measured.
    let targetPosition =
      anchor.edge === "end"
        ? document.length
        : anchor.edge === "start"
          ? 0
          : line.from;
    const readAnchor = () => {
      if (generation !== anchorGeneration) return null;
      if (view.state.doc !== document || view.scrollDOM.clientHeight === 0)
        return { cancelled: true as const, actual: getScrollAnchor() };
      const line = view.state.doc.line(
        Math.max(1, Math.min(view.state.doc.lines, Math.round(anchor.line))),
      );
      const block = view.lineBlockAt(line.from);
      const lastBlock = view.lineBlockAt(endLine.from);
      const padding = view.documentPadding.top;
      const target =
        anchor.edge === "end"
          ? padding +
            view.lineBlockAt(view.state.doc.length).bottom -
            view.scrollDOM.clientHeight
          : anchor.edge === "start" ||
              (anchor.line <= 1 && anchor.fraction === 0)
            ? 0
            : padding +
              block.top +
              Math.max(0, Math.min(1, anchor.fraction)) *
                Math.max(0, lastBlock.bottom - block.top);
      const top = Math.max(
        0,
        Math.min(
          view.scrollDOM.scrollHeight - view.scrollDOM.clientHeight,
          target,
        ),
      );
      return {
        cancelled: false as const,
        top,
        actual: anchorAtTop(top),
      };
    };
    const writeAnchor = (measured: ReturnType<typeof readAnchor>) => {
      if (measured === null || generation !== anchorGeneration) return;
      if (!measured.cancelled) {
        view.scrollDOM.scrollTop = measured.top;
        view.scrollDOM.scrollLeft = left;
      }
      anchorPending = false;
      const finish = finishAnchor;
      finishAnchor = undefined;
      finish?.(measured.actual, measured.cancelled);
    };
    // A realized target needs no scroll effect or deferred jump. Settle before
    // the next pointer gesture can sample coordinates in the new editor mode.
    if (view.scrollDOM.clientHeight > 0) {
      // A layout effect can run before ResizeObserver schedules CodeMirror's
      // measurement. Explicitly measure the new width before restoring an end
      // or fraction, including the fast path for already-rendered text.
      view.requestMeasure();
      view.lineBlockAtHeight(0);
      if (anchor.edge === undefined && anchor.fraction > 0) {
        const first = view.lineBlockAt(line.from);
        const last = view.lineBlockAt(endLine.from);
        const target =
          first.top +
          Math.max(0, Math.min(1, anchor.fraction)) *
            Math.max(0, last.bottom - first.top);
        const block = view.lineBlockAtHeight(target);
        const fraction = Math.max(
          0,
          Math.min(1, (target - block.top) / Math.max(1, block.height)),
        );
        targetPosition =
          block.from + Math.round(fraction * (block.to - block.from));
      }
      if (
        view.visibleRanges.some(
          (range) => targetPosition >= range.from && targetPosition <= range.to,
        )
      ) {
        writeAnchor(readAnchor());
        return;
      }
    }
    view.dispatch({
      effects: EditorView.scrollIntoView(targetPosition, {
        y: "start",
        yMargin: 0,
      }),
    });
    anchorAnimation = requestAnimationFrame(() => {
      anchorAnimation = 0;
      if (generation !== anchorGeneration) return;
      view.requestMeasure({ read: readAnchor, write: writeAnchor });
    });
  };

  const focusedResizeElement = () => {
    const active = view.root.activeElement;
    return active === view.contentDOM ||
      (active &&
        view.contentDOM.contains(active) &&
        active.matches(
          ".cm-md-table-preview input, .cm-md-table-preview textarea",
        ) &&
        view.state.field(previewCellState, false))
      ? active
      : null;
  };
  const resizeFocusBounds = (active: Element) => {
    if (active !== view.contentDOM) return active.getBoundingClientRect();
    const { head, anchor, assoc } = view.state.selection.main;
    return view.visibleRanges.some(({ from, to }) => from <= head && head <= to)
      ? view.coordsAtPos(head, assoc || (head > anchor ? -1 : 1))
      : null;
  };
  const isFocusInScrollViewport = (
    bounds: ReturnType<typeof resizeFocusBounds>,
  ) => {
    if (!bounds || bounds.bottom <= bounds.top) return false;
    const viewport = view.scrollDOM.getBoundingClientRect();
    return (
      bounds.left >= viewport.left &&
      bounds.right <= viewport.left + view.scrollDOM.clientWidth &&
      bounds.top >= viewport.top &&
      bounds.bottom <= viewport.top + view.scrollDOM.clientHeight
    );
  };
  const measureResizeFocus = () => {
    // A width change can rewrap the caret before the resize callback runs.
    // Retain the last reading from the old layout until the resize is handled.
    if (
      anchorPending ||
      view.scrollDOM.clientWidth !== scrollWidth ||
      view.scrollDOM.clientHeight !== scrollHeight
    )
      return;
    const active = focusedResizeElement();
    visibleResizeFocus =
      active && isFocusInScrollViewport(resizeFocusBounds(active))
        ? { active, epoch: navigationEpoch }
        : null;
  };
  const focusMeasurement = { read: measureResizeFocus };
  scheduleResizeFocusMeasurement = () => view.requestMeasure(focusMeasurement);

  const keepResizeFocusVisible = (active: Element, widthChanged: boolean) => {
    cancelAnchor();
    const generation = ++anchorGeneration;
    const epoch = navigationEpoch;
    const selection = view.state.selection;
    anchorPending = true;
    const correct = () => {
      anchorAnimation = 0;
      if (generation !== anchorGeneration) return;
      if (
        navigationEpoch !== epoch ||
        view.root.activeElement !== active ||
        (widthChanged && view.composing)
      ) {
        anchorPending = false;
        scheduleResizeFocusMeasurement();
        return;
      }
      // A scroll or a completed layout may have revealed the focus while
      // this correction was pending. Keep that newer reading position.
      const bounds = resizeFocusBounds(active);
      const viewport = view.scrollDOM.getBoundingClientRect();
      if (
        isFocusInScrollViewport(bounds) ||
        (!widthChanged &&
          (!bounds ||
            bounds.left < viewport.left ||
            bounds.right > viewport.left + view.scrollDOM.clientWidth))
      ) {
        anchorPending = false;
        scheduleResizeFocusMeasurement();
        if (widthChanged) scrollListener?.("layout");
        return;
      }
      const width = view.scrollDOM.clientWidth;
      const height = view.scrollDOM.clientHeight;
      if (!widthChanged) anchorPending = false;
      scrollListener?.("edit");
      // The table scroll handler maps this semantic selection to its cell.
      view.dispatch({
        effects: EditorView.scrollIntoView(selection.main, {
          y: "nearest",
          yMargin: view.state.facet(EditorView.cursorScrollMargin).y,
        }),
      });
      if (!widthChanged || generation !== anchorGeneration) return;
      // CodeMirror applies the scroll in its next measurement. Keep the
      // original visible focus until that scroll and any newer reflow settle.
      anchorAnimation = requestAnimationFrame(() => {
        if (generation !== anchorGeneration) return;
        if (
          width !== view.scrollDOM.clientWidth ||
          height !== view.scrollDOM.clientHeight
        ) {
          correct();
          return;
        }
        anchorAnimation = 0;
        anchorPending = false;
        scheduleResizeFocusMeasurement();
      });
    };
    anchorAnimation = requestAnimationFrame(correct);
  };

  const updateScrollLayout = () => {
    const width = view.scrollDOM.clientWidth;
    const height = view.scrollDOM.clientHeight;
    if (width === scrollWidth && height === scrollHeight) return false;
    const previousWidth = scrollWidth;
    const previousHeight = scrollHeight;
    scrollWidth = width;
    scrollHeight = height;
    if (
      width !== previousWidth &&
      width > 0 &&
      height > 0 &&
      !anchorPending &&
      !view.composing &&
      visibleResizeFocus?.epoch === navigationEpoch &&
      visibleResizeFocus.active === view.root.activeElement
    ) {
      keepResizeFocusVisible(visibleResizeFocus.active, true);
      return true;
    }
    if (width === previousWidth && height > 0 && height < previousHeight) {
      view.lineBlockAtHeight(0);
      const top = view.scrollDOM.scrollTop;
      const padding = view.documentPadding.top;
      const bottom = padding + view.lineBlockAt(view.state.doc.length).bottom;
      const atStart = top <= padding + 1;
      // A notice or shorter window removes viewport height without scrolling.
      const wasAtEnd =
        bottom <= top + previousHeight + 1 &&
        (!atStart ||
          (view.state.doc.length > 0 &&
            view.state.selection.main.head === view.state.doc.length));
      const active = focusedResizeElement();
      const bounds = active ? resizeFocusBounds(active) : null;
      const viewport = view.scrollDOM.getBoundingClientRect();
      const intent = viewportResizeIntent(
        previousHeight,
        height,
        bounds &&
          bounds.left >= viewport.left &&
          bounds.right <= viewport.left + view.scrollDOM.clientWidth
          ? {
              top: bounds.top - viewport.top,
              bottom: bounds.bottom - viewport.top,
            }
          : null,
        wasAtEnd ? Math.max(0, bottom - top - height) : null,
      );
      if (intent === "end") {
        cancelAnchor();
        scrollToAnchor(
          { line: view.state.doc.lines, fraction: 0, edge: "end" },
          (actual, cancelled) => {
            if (!cancelled && actual.edge === "end") scrollListener?.("layout");
          },
        );
        return true;
      }
      if (intent === "focus" && active) {
        keepResizeFocusVisible(active, false);
        return true;
      }
    }
    scheduleResizeFocusMeasurement();
    scrollListener?.("layout");
    return true;
  };
  const scrollResizeObserver = new ResizeObserver(updateScrollLayout);
  scrollResizeObserver.observe(view.scrollDOM);
  scheduleResizeFocusMeasurement();

  const preserveWritingPosition = (resize: () => boolean) => {
    if (view.scrollDOM.clientHeight === 0) {
      resize();
      return;
    }
    const anchor = getScrollAnchor();
    const active = focusedResizeElement();
    const focused =
      active &&
      !isComposing() &&
      isFocusInScrollViewport(resizeFocusBounds(active))
        ? { active, epoch: navigationEpoch }
        : null;
    if (!resize()) return;
    scrollToAnchor(anchor, (_actual, cancelled) => {
      if (cancelled) return;
      if (
        focused &&
        focused.epoch === navigationEpoch &&
        view.root.activeElement === focused.active
      ) {
        keepResizeFocusVisible(focused.active, true);
      } else {
        scrollListener?.("layout");
      }
    });
  };

  let writingWidth: number | "fill" = 820;
  const setWritingWidth: SourceEditor["setWritingWidth"] = (width) => {
    if (
      destroyed ||
      width === writingWidth ||
      (width !== "fill" && (!Number.isFinite(width) || width <= 0))
    )
      return;
    preserveWritingPosition(() => {
      const before = view.contentDOM.clientWidth;
      writingWidth = width;
      view.dom.style.setProperty(
        "--md-writing-width",
        width === "fill" ? "100%" : `${width}px`,
      );
      return view.contentDOM.clientWidth !== before;
    });
  };

  let writingLineHeight: number | null = null;
  let writingParagraphGap: number | null = null;
  const setWritingSpacing: SourceEditor["setWritingSpacing"] = (
    lineHeight,
    paragraphGap,
  ) => {
    if (
      destroyed ||
      (writingLineHeight === lineHeight && writingParagraphGap === paragraphGap)
    )
      return;
    preserveWritingPosition(() => {
      writingLineHeight = lineHeight;
      writingParagraphGap = paragraphGap;
      if (lineHeight === null)
        view.dom.style.removeProperty("--md-writing-line-height");
      else
        view.dom.style.setProperty(
          "--md-writing-line-height",
          String(lineHeight),
        );
      if (paragraphGap === null)
        view.dom.style.removeProperty("--md-paragraph-gap");
      else
        view.dom.style.setProperty("--md-paragraph-gap", String(paragraphGap));
      return true;
    });
  };

  let fontSize = initialPreferences.fontSize;
  const updatePreferences = createEditorPreferencesUpdater(
    initialPreferences,
    (next) => {
      const applyPreferences = () => {
        view.dispatch({
          effects: preferences.reconfigure(
            createEditorPreferencesExtension(next),
          ),
        });
        return true;
      };
      if (next.fontSize === fontSize) applyPreferences();
      else preserveWritingPosition(applyPreferences);
      fontSize = next.fontSize;
    },
  );

  return {
    getText: () => view.state.sliceDoc(),
    getVisibleTableLine: () => {
      const selection = view.state.selection;
      if (
        view.composing ||
        view.root.activeElement !== view.contentDOM ||
        selection.ranges.length !== 1 ||
        !selection.main.empty
      )
        return null;
      const bounds = view.coordsAtPos(selection.main.head);
      const top = view.scrollDOM.getBoundingClientRect().top;
      if (
        bounds === null ||
        bounds.top < top ||
        bounds.bottom > top + view.scrollDOM.clientHeight
      )
        return null;
      let node = syntaxTreeAt(view.state, selection.main.head).resolve(
        selection.main.head,
        -1,
      );
      while (node.name !== "Table") {
        if (node.parent === null) return null;
        node = node.parent;
      }
      return view.state.doc.lineAt(selection.main.head).number;
    },
    undo: () => {
      if (view.state.readOnly || view.composing) return false;
      const applied = undo(view);
      if (!focusPreviewCell(view)) view.focus();
      return applied;
    },
    redo: () => {
      if (view.state.readOnly || view.composing) return false;
      const applied = redo(view);
      if (!focusPreviewCell(view)) view.focus();
      return applied;
    },
    captureSavePoint: () => {
      view.dispatch({
        effects:
          view.state.field(savedDocumentState, false) === undefined
            ? StateEffect.appendConfig.of(createSavedDocumentState(true))
            : [],
        annotations: [
          isolateHistory.of("full"),
          Transaction.addToHistory.of(false),
        ],
      });
      return captureSourceSavePoint(view.state);
    },
    recordSavePoint: (point) => {
      if (view.state.field(savedDocumentState, false) === undefined) {
        view.dispatch({
          effects: StateEffect.appendConfig.of(createSavedDocumentState(true)),
          annotations: Transaction.addToHistory.of(false),
        });
      }
      view.dispatch({
        effects: recordSourceSavePoint.of(point),
        annotations: Transaction.addToHistory.of(false),
      });
      return getSourceSavePointStatus(view.state) === true;
    },
    getSelection: () => ({
      anchor: view.state.selection.main.anchor,
      head: view.state.selection.main.head,
    }),
    getLineColumn: () => {
      const head = view.state.selection.main.head;
      const doc = view.state.doc;
      const line = doc.lineAt(head);
      return {
        line: line.number,
        column: head - line.from + 1,
        lineCount: doc.lines,
      };
    },
    resolveLineColumn: ({ line, column }) => {
      const doc = view.state.doc;
      if (!Number.isInteger(line) || line < 1 || line > doc.lines)
        return { kind: "line", maximum: doc.lines };
      const source = doc.line(line);
      const maximum = source.length + 1;
      if (!Number.isInteger(column) || column < 1 || column > maximum)
        return { kind: "column", maximum };
      const offset = column - 1;
      const before = source.text.charCodeAt(offset - 1);
      const after = source.text.charCodeAt(offset);
      if (
        before >= 0xd800 &&
        before <= 0xdbff &&
        after >= 0xdc00 &&
        after <= 0xdfff
      )
        return { kind: "insideCharacter" };
      return { kind: "position", position: source.from + offset };
    },
    restoreSelection: (selection) => {
      const clamp = (position: number) =>
        Math.max(0, Math.min(view.state.doc.length, position));
      view.dispatch({
        selection: {
          anchor: clamp(selection.anchor),
          head: clamp(selection.head),
        },
      });
    },
    focus: () => {
      if (!focusPreviewCell(view)) view.focus();
    },
    separateUndoGroup: () => {
      view.dispatch({ annotations: isolateHistory.of("full") });
    },
    replaceText: (text) => {
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: text },
      });
    },
    applyTextChange: (change, userEvent) => {
      view.dispatch({
        changes: change,
        ...(userEvent === undefined
          ? {}
          : {
              annotations: [
                Transaction.userEvent.of(userEvent),
                isolateHistory.of("full"),
              ],
            }),
      });
    },
    getScrollAnchor,
    captureLinkLocation,
    scrollToAnchor: (anchor, onSettled) => {
      contextSelectionRequest++;
      scrollToAnchor(anchor, onSettled);
    },
    setScrollListener: (listener) => {
      scrollListener = listener;
      scrollWidth = view.scrollDOM.clientWidth;
      scrollHeight = view.scrollDOM.clientHeight;
    },
    getSelectedText: () =>
      view.state.sliceDoc(
        view.state.selection.main.from,
        view.state.selection.main.to,
      ),
    getSearchSelection: () => {
      if (
        isComposing() ||
        view.state.field(documentSearchScope) ||
        view.state.field(previewCellState, false)?.selecting
      )
        return null;
      syncPreviewCellSelection(view);
      const { doc, selection } = view.state;
      const { from, to } = selection.main;
      if (
        selectionFromSearch ||
        selection.ranges.length !== 1 ||
        from === to ||
        to - from > 1024 ||
        to > doc.lineAt(from).to
      )
        return null;
      const value = view.state.sliceDoc(from, to);
      return value.trim() ? value : null;
    },
    getClipboardText: (format) => {
      if (isComposing()) return { status: "composing" };
      const browserWindow = view.dom.ownerDocument.defaultView!;
      return prepareClipboardCopy(
        view.state,
        format,
        (source) =>
          renderMarkdownToSafeHtml(
            source,
            browserWindow,
            view.state.facet(editingMarkdownProfile),
          ),
        (html, representation) =>
          representation === "plain"
            ? renderedMarkdownToPlainText(html, browserWindow)
            : sanitizeRenderedMarkdown(html, browserWindow),
        mode === "hybrid" ? getPreviewTableClipboardTarget(view.state) : null,
        mode === "hybrid",
      );
    },
    getCodeBlockCopy: (target) => {
      if (isComposing()) return { status: "composing" };
      const { state } = view;
      const block = target ?? codeBlockAt(state, state.selection.main.head);
      const text = block && codeTextAtRange(state, block.from, block.to);
      if (text === null) return { status: "unavailable" };
      return text === "" ? { status: "empty" } : { status: "ready", text };
    },
    autoIndentCodeBlock: (target) => {
      if (destroyed || isComposing() || options.parent.hidden)
        return "unavailable";
      const plan = prepareCodeIndentation(view.state, target);
      view.focus();
      if (plan.status !== "ready") return plan.status;
      cancelAnchor();
      const head = view.state.selection.main.head;
      view.dispatch(
        codeIndentationTransaction(
          plan.changes,
          !target || (head >= target.from && head <= target.to),
        ),
      );
      return "applied";
    },
    insertMarkdownText: (value) => {
      if (
        destroyed ||
        view.state.readOnly ||
        isComposing() ||
        options.parent.hidden
      )
        return false;
      syncPreviewCellSelection(view);
      if (!focusPreviewCell(view)) view.focus();
      return (
        view.dom.contains(view.root.activeElement) &&
        applyPlainText(value) === "applied"
      );
    },
    pastePlainText: (readText, stillWanted) =>
      withClipboardRead(readText, applyPlainText, stillWanted),
    pasteClipboard: (read, stillWanted) =>
      withClipboardRead(
        read,
        (clipboardData) => {
          if (!clipboardData.types.length) return "empty";
          const rectangle = view.state.field(
            previewCellState,
            false,
          )?.selecting;
          const images = supportedImageFiles(clipboardData.files);
          if (!rectangle && images.length && options.onImageFiles) {
            options.onImageFiles(images);
            return "applied";
          }
          const active = view.root.activeElement;
          const cellInput =
            active instanceof HTMLTextAreaElement &&
            active.classList.contains("cm-md-cell-input") &&
            view.dom.contains(active);
          const target = rectangle
            ? previewTableSelectionElement(view)
            : cellInput
              ? active
              : view.contentDOM;
          if (!target) return "unavailable";
          revealClipboardEdit();
          if (
            !target.dispatchEvent(
              new ClipboardEvent("paste", {
                clipboardData,
                bubbles: true,
                cancelable: true,
              }),
            )
          )
            return "applied";
          return cellInput && target === active
            ? applyPlainText(clipboardData.getData("text/plain"))
            : "unavailable";
        },
        stillWanted,
      ),
    async copyContextSelection(write, cut, stillWanted, allowLinewise = false) {
      if (
        destroyed ||
        options.parent.hidden ||
        isComposing() ||
        !stillWanted() ||
        (cut && view.state.readOnly)
      )
        return "cancelled";
      syncPreviewCellSelection(view);
      if (
        (!allowLinewise &&
          !view.state.field(previewCellState, false)?.selecting) ||
        !focusPreviewCell(view)
      )
        view.focus();
      const focused = view.root.activeElement;
      if (!view.dom.contains(focused)) return "unavailable";
      const { state } = view;
      const cell = state.field(previewCellState, false);
      const rectangle = cell?.selecting;
      const target = rectangle
        ? previewTableSelectionElement(view)
        : cell && allowLinewise && focused instanceof HTMLTextAreaElement
          ? focused
          : view.contentDOM;
      if (!target) return "unavailable";
      const empty = state.selection.ranges.every((range) => range.empty);
      const linewise = empty && allowLinewise && !cell;
      if (empty && !linewise && !rectangle) return "empty";
      const lines = linewise
        ? [
            ...new Set(
              state.selection.ranges.map(
                ({ from }) => state.doc.lineAt(from).number,
              ),
            ),
          ].map((number) => state.doc.line(number))
        : null;
      const data = new DataTransfer();
      if (lines) {
        if (lines.every(({ from }) => from === state.doc.length))
          return "empty";
        data.setData(
          "text/plain",
          lines.map(({ text }) => text).join(state.lineBreak),
        );
      } else {
        target.dispatchEvent(
          new ClipboardEvent("copy", {
            clipboardData: data,
            bubbles: true,
            cancelable: true,
          }),
        );
      }
      if (!data.types.includes("text/plain")) {
        if (rectangle) return "unavailable";
        data.setData(
          "text/plain",
          state.selection.ranges
            .map(({ from, to }) => state.sliceDoc(from, to))
            .filter(Boolean)
            .join(state.lineBreak),
        );
      }
      const epoch = navigationEpoch;
      let focusMoved = false;
      const onFocusOut = () => {
        focusMoved = true;
      };
      const isCurrent = () =>
        !destroyed &&
        !focusMoved &&
        epoch === navigationEpoch &&
        !options.parent.hidden &&
        view.root.activeElement === focused &&
        view.dom.contains(focused) &&
        view.state.field(previewCellState, false) === cell &&
        !isComposing() &&
        stillWanted();
      view.dom.addEventListener("focusout", onFocusOut);
      try {
        await write(data);
      } catch {
        return isCurrent() ? "failed" : "cancelled";
      } finally {
        view.dom.removeEventListener("focusout", onFocusOut);
      }
      if (!isCurrent()) return "cancelled";
      if (cut) {
        if (
          view.state.readOnly ||
          view.state.doc !== state.doc ||
          !view.state.selection.eq(state.selection)
        )
          return "cancelled";
        revealClipboardEdit();
        if (rectangle)
          return clearPreviewTableSelection(view) ? "applied" : "unavailable";
        if (lines) {
          view.dispatch({
            changes: lines.map(({ from, to }) => ({
              from,
              to: Math.min(state.doc.length, to + 1),
            })),
            annotations: isolateHistory.of("full"),
            userEvent: "delete.cut",
            scrollIntoView: true,
          });
          return "applied";
        }
        const semantic = state.facet(selectionInputEnabled);
        const retained = semantic
          ? createSelectionInputTransaction(
              state,
              state.selection.ranges.map(() => Text.empty),
              "cut",
            )
          : null;
        applyCurrentWordDeletion(view, {
          status: "ready",
          semantic: retained !== null,
          transaction: {
            ...(retained ?? state.replaceSelection(Text.empty)),
            annotations: isolateHistory.of("full"),
            userEvent: "delete.cut.selection",
            scrollIntoView: true,
          },
        });
      }
      return "applied";
    },
    getImageTarget: (selectionOnly = false) => {
      const { state } = view;
      const { main, ranges } = state.selection;
      if (selectionOnly && ranges.length !== 1) return null;
      const position = selectionOnly && !main.empty ? main.from + 1 : main.head;
      const target = markdownImageAtPosition(state, position);
      return target &&
        (!selectionOnly || (main.from >= target.from && main.to <= target.to))
        ? target
        : null;
    },
    finishMathBlock: () => !destroyed && runFinishMathBlock(view),
    getFormulaEditTarget: () =>
      destroyed || isComposing() ? null : prepareFormulaEdit(view.state),
    getFormulaCopyTarget: () => {
      if (destroyed || isComposing()) return null;
      const state = view.state;
      const formula = readFormulaSource(state);
      return (
        formula && {
          ...formula,
          isCurrent: () =>
            !destroyed &&
            !isComposing() &&
            view.state.doc === state.doc &&
            view.state.selection.eq(state.selection),
        }
      );
    },
    editFormula: (target, source) => {
      if (destroyed || isComposing()) return false;
      const transaction = createFormulaEdit(view.state, target, source);
      if (!transaction) return false;
      view.dispatch(transaction);
      return true;
    },
    getAlertTarget: () =>
      destroyed || isComposing() || view.state.field(previewCellState, false)
        ? null
        : prepareMarkdownAlert(view.state),
    editAlert: (kind) => {
      if (
        destroyed ||
        isComposing() ||
        view.state.field(previewCellState, false)
      )
        return false;
      const transaction = createMarkdownAlertEdit(view.state, kind);
      if (!transaction) return false;
      view.dispatch(transaction);
      return true;
    },
    getLinkTarget: () => prepareMarkdownLink(view.state),
    getRemovableLinkTarget: () => {
      const { state } = view;
      return removableLinkForSelection(
        state,
        markdownLinkAtPosition(state, state.selection.main.head, true),
      );
    },
    insertDocumentLink: (label, address, position) => {
      if (destroyed || view.state.readOnly || isComposing()) return false;
      if (position === undefined) syncPreviewCellSelection(view);
      const state = view.state;
      if (state.selection.ranges.length !== 1) return false;
      const range =
        position === undefined
          ? state.selection.main
          : EditorSelection.cursor(position);
      let edit: TransactionSpec | null;
      if (range.empty) {
        if (isLiteralBlockCaret(state, range.head)) return false;
        const target = prepareMarkdownLink(state, range);
        edit =
          target && !target.existing
            ? createMarkdownLinkEdit(state, target, label, address)
            : null;
      } else edit = createMarkdownLinkPaste(state, address, range);
      if (!edit?.changes) return false;
      view.dispatch({ ...edit, userEvent: "input.link.edit" });
      if (position !== undefined || !focusPreviewCell(view)) view.focus();
      return true;
    },
    documentLinkDropPoint: (x, y) => {
      if (destroyed || view.state.readOnly) return null;
      const hit = view.dom.ownerDocument.elementFromPoint(x, y);
      if (
        !hit ||
        !view.contentDOM.contains(hit) ||
        hit.closest('[contenteditable="false"]')
      )
        return null;
      const position = view.posAtCoords({ x, y });
      if (position === null) return null;
      const caret = view.coordsAtPos(position);
      return caret
        ? {
            position,
            left: caret.left,
            top: caret.top,
            height: caret.bottom - caret.top,
          }
        : null;
    },
    getLinkDestination: () =>
      linkTargetAtPosition(view.state, view.state.selection.main.head),
    getFootnoteTarget: (intent) => prepareMarkdownFootnote(view.state, intent),
    insertFootnoteReference: (target, identifier) => {
      if (destroyed || isComposing()) return false;
      const transaction = createMarkdownFootnoteReferenceEdit(
        view.state,
        target,
        identifier,
      );
      if (!transaction) return false;
      view.dispatch(transaction);
      if (!focusPreviewCell(view)) view.focus();
      return true;
    },
    getDocumentInformationTarget: () =>
      prepareMarkdownDocumentInformation(view.state),
    editDocumentInformation: (target, patch) => {
      if (view.composing) return "请先完成当前输入，再修改文档信息。";
      const result = createMarkdownDocumentInformationEdit(
        view.state,
        target,
        patch,
      );
      if (result.error) return result.error;
      if (result.transaction) view.dispatch(result.transaction);
      if (!focusPreviewCell(view)) view.focus();
      return null;
    },
    navigateFootnote: () =>
      !view.state.field(typingStyleState, false)?.composing &&
      navigateMarkdownFootnote(
        view,
        view.state.selection.main.head,
        Boolean(view.state.field(previewCellState, false)),
        focusPreviewCell,
      ),
    editFootnote: (target, content) => {
      if (
        view.composing ||
        view.state.field(typingStyleState, false)?.composing
      )
        return false;
      const transaction = createMarkdownFootnoteEdit(
        view.state,
        target,
        content,
      );
      if (!transaction) return false;
      view.dispatch(transaction);
      if (!focusPreviewCell(view)) view.focus();
      return true;
    },
    editLink,
    editLinkToHeading,
    editImage: (target, alt, source, scope, presentation) => {
      const transaction = createMarkdownImageEdit(
        view.state,
        target,
        alt,
        source,
        scope,
        presentation,
      );
      if (transaction === null) return false;
      view.dispatch(transaction);
      view.focus();
      return true;
    },
    format: (command) => {
      if (command === "inlineMath") {
        const cell = view.state.field(previewCellState, false);
        if (cell?.idle || cell?.selecting) return;
      }
      if (command === "footnoteNavigate") {
        navigateMarkdownFootnote(
          view,
          view.state.selection.main.head,
          Boolean(view.state.field(previewCellState, false)),
          focusPreviewCell,
        );
        return;
      }
      runMarkdownFormat(command)(view);
      focusPreviewCell(view);
    },
    insertTask: () => {
      runMarkdownFormat("taskList")(view);
    },
    insertTable: (size = { columns: 3, rows: 1 }) => {
      const transaction = createTableInsertionTransaction(view.state, size);
      if (!transaction) return false;
      view.dispatch({ ...transaction, annotations: isolateHistory.of("full") });
      view.focus();
      return true;
    },
    insertDiagram: (template) => {
      if (
        view.composing ||
        view.state.field(typingStyleState, false)?.composing
      )
        return false;
      const transaction = createDiagramInsertionTransaction(
        view.state,
        template,
      );
      if (!transaction) return false;
      view.dispatch(transaction);
      view.focus();
      return true;
    },
    getDiagramEditTarget: () =>
      destroyed || isComposing() ? null : prepareDiagramEdit(view.state),
    getDiagramImageTarget: () => {
      if (destroyed || isComposing()) return null;
      const state = view.state;
      const source = readDiagramSource(state);
      return source === null
        ? null
        : {
            source,
            isCurrent: () =>
              !destroyed &&
              !isComposing() &&
              view.state.doc === state.doc &&
              view.state.selection.eq(state.selection) &&
              view.state.facet(editingMarkdownProfile) ===
                state.facet(editingMarkdownProfile),
          };
    },
    editDiagram: (target, source) => {
      if (destroyed || isComposing()) return false;
      const transaction = createDiagramEdit(view.state, target, source);
      if (!transaction) return false;
      view.dispatch(transaction);
      return true;
    },
    editTable: (command) => {
      if (
        view.composing ||
        view.state.field(typingStyleState, false)?.composing
      )
        return false;
      const edited = view.state.field(previewCellState, false)
        ? editPreviewTable(view, command)
        : runTableEdit(command)(view);
      focusPreviewCell(view);
      return edited;
    },
    getTableResizeTarget: () => {
      if (
        view.composing ||
        view.state.field(typingStyleState, false)?.composing
      )
        return null;
      return prepareTableResize(
        view.state,
        view.state.field(previewCellState, false) ?? undefined,
      );
    },
    getCodeFenceInfoTarget: (range) => {
      if (
        view.composing ||
        view.state.field(typingStyleState, false)?.composing
      )
        return null;
      return prepareCodeFenceInfo(view.state, range);
    },
    restoreCodeFenceInfoSelection: (target) => {
      const spec = createCodeFenceSelectionRestore(view.state, target);
      if (!spec) return false;
      view.dispatch(spec);
      return true;
    },
    editCodeFenceInfo: (target, info) => {
      if (
        view.composing ||
        view.state.field(typingStyleState, false)?.composing
      )
        return false;
      const restore = createCodeFenceSelectionRestore(view.state, target),
        spec = createCodeFenceInfoEdit(view.state, target, info);
      if (!restore || !spec) return false;
      view.dispatch(restore);
      view.dispatch(spec);
      view.focus();
      return true;
    },
    restoreTableResizeSelection: (target) => {
      const transaction = createTableResizeSelectionRestore(view.state, target);
      if (!transaction) return false;
      view.dispatch(transaction);
      return true;
    },
    resizeTable: (target, size) => {
      if (
        view.composing ||
        view.state.field(typingStyleState, false)?.composing
      )
        return false;
      const restore = createTableResizeSelectionRestore(view.state, target);
      if (!restore) return false;
      const transaction = createTableResizeTransaction(
        view.state,
        target,
        size,
      );
      if (!transaction) return false;
      view.dispatch(restore);
      const cell = view.state.field(previewCellState, false);
      const changes = view.state.changes(transaction.changes ?? []);
      view.dispatch({
        ...transaction,
        ...(cell && !changes.empty
          ? {
              effects: editPreviewCell.of({
                ...cell,
                from: changes.mapPos(cell.from, -1),
                to: changes.mapPos(cell.to, 1),
                row: Math.min(cell.row, size.rows),
                column: Math.min(cell.column, size.columns - 1),
                selecting: false,
                idle: false,
                anchorRow: undefined,
                anchorColumn: undefined,
              }),
            }
          : {}),
      });
      if (!focusPreviewCell(view)) view.focus();
      return true;
    },
    openSearch: () => openSearchPanel(view),
    runSearch: (query, replacement, options, action) => {
      const scope = view.state.field(documentSearchScope);
      const searchQuery = new SearchQuery({
        // Keep escaped source characters literal without changing replacement escapes.
        search:
          options.literalSelection && !options.regularExpression
            ? query.replaceAll("\\", "\\\\")
            : query,
        // CodeMirror expands $& but leaves $0 literal. Consume $$ as a pair
        // so an escaped dollar never becomes a reference.
        replace: options.regularExpression
          ? replacement.replace(
              /\$(\$|0(?!\d))/gu,
              (token, reference: string) => (reference === "0" ? "$&" : token),
            )
          : replacement,
        caseSensitive: options.caseSensitive,
        wholeWord: options.wholeWord,
        regexp: options.regularExpression,
        test: scope ? documentSearchScopeTest : undefined,
      });
      view.dispatch({ effects: setSearchQuery.of(searchQuery) });
      if (action === "update") return searchQuery.valid;
      if (
        !searchQuery.valid ||
        scope === "invalid" ||
        (scope && scope.from === scope.to)
      )
        return false;
      if (
        (action === "replace" || action === "replaceAll") &&
        view.state.readOnly
      )
        return false;
      if (action === "next") return findNext(view);
      if (action === "previous") return findPrevious(view);
      if (action === "selectMatches") {
        if (isComposing() || !selectMatches(view)) return false;
        headingRequest++;
        cancelAnchor();
        scrollListener?.("reveal");
        view.dispatch({
          effects: editPreviewCell.of(null),
          scrollIntoView: true,
        });
        view.focus();
        return true;
      }
      if (action === "replace") return replaceNext(view);
      return replaceAll(view);
    },
    toggleSearchScope: () => {
      if (isComposing()) return false;
      let next: DocumentSearchScope = null;
      if (!view.state.field(documentSearchScope)) {
        if (view.state.field(previewCellState, false)?.selecting) return false;
        syncPreviewCellSelection(view);
        const selection = view.state.selection;
        if (
          selectionFromSearch ||
          selection.ranges.length !== 1 ||
          selection.main.empty
        )
          return false;
        next = { from: selection.main.from, to: selection.main.to };
      }
      view.dispatch({
        effects: [
          setDocumentSearchScope.of(next),
          setSearchQuery.of(
            new SearchQuery({
              ...getSearchQuery(view.state),
              test: next ? documentSearchScopeTest : undefined,
            }),
          ),
        ],
      });
      return true;
    },
    setSearchStatusListener: (listener) => {
      view.plugin(documentSearchTracker)?.setListener(listener);
    },
    isComposing,
    deleteWord,
    deleteBlock,
    deleteStyleScope,
    deleteSentenceOrLine,
    moveBlock,
    moveSection,
    getSectionPlacementTargets: (items, from) =>
      view.plugin(outlineTrackerPlugin)?.isCurrent(items)
        ? outlineSectionTargets(items, view.state.doc, from)
        : [],
    placeSection,
    selectSection,
    duplicateBlock: (stillWanted = () => true, onUnavailable, listOnly) =>
      runRangeEdit(
        "duplicateBlock",
        stillWanted,
        onUnavailable,
        undefined,
        listOnly,
      ),
    selectDocument: (kind) => {
      if (destroyed || isComposing() || options.parent.hidden) return false;
      headingRequest++;
      contextSelectionRequest++;
      navigationEpoch++;
      cancelAnchor();
      scrollListener?.("reveal");
      syncPreviewCellSelection(view);
      const { state } = view;
      const cell = state.field(previewCellState, false);
      if (cell && kind === "word") {
        const bounds =
          !cell.selecting &&
          tableCellRange(state, cell.from, cell.to, cell.row, cell.column);
        const word = bounds && state.wordAt(state.selection.main.head);
        if (
          bounds &&
          word &&
          word.from >= bounds.from &&
          word.to <= bounds.to
        ) {
          view.dispatch({
            selection: EditorSelection.single(word.from, word.to),
            userEvent: "select.table.cell",
          });
          focusPreviewCell(view);
          return true;
        }
        focusPreviewCell(view);
        return false;
      }
      if (cell) view.dispatch({ effects: editPreviewCell.of(null) });
      const applied = documentSelectionCommands[kind](view);
      view.focus();
      return applied;
    },
    selectCodeBody: (block) => {
      if (destroyed || isComposing() || options.parent.hidden) return false;
      const selection = prepareCodeBodySelection(view.state, {
        kind: "command",
        block,
      });
      if (!selection) return false;
      headingRequest++;
      contextSelectionRequest++;
      navigationEpoch++;
      cancelAnchor();
      scrollListener?.("reveal");
      view.dispatch(selection);
      view.focus();
      return true;
    },
    selectContext: (kind, stillWanted = () => true) => {
      if (
        destroyed ||
        view.composing ||
        view.state.field(typingStyleState, false)?.composing ||
        isPreviewTableComposing(view)
      )
        return false;
      const request = ++headingRequest;
      navigationEpoch++;
      const contextRequest = ++contextSelectionRequest;
      cancelAnchor();
      scrollListener?.("reveal");
      if (runContextSelection(view, kind)) return true;
      if (kind !== "scope") return false;
      view.focus();
      const state = view.state,
        epoch = navigationEpoch;
      const focused = view.dom.ownerDocument.activeElement;
      const isCurrent = () =>
        !destroyed &&
        request === headingRequest &&
        contextRequest === contextSelectionRequest &&
        epoch === navigationEpoch &&
        view.state.doc === state.doc &&
        view.state.selection.eq(state.selection) &&
        view.dom.ownerDocument.activeElement === focused &&
        !view.composing &&
        !view.state.field(typingStyleState, false)?.composing &&
        !isPreviewTableComposing(view) &&
        !options.parent.hidden &&
        stillWanted();
      void (async () => {
        let transaction: ReturnType<typeof prepareContextSelection> = null;
        while (transaction === null) {
          await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
          if (!isCurrent()) return;
          transaction = prepareContextSelection(state, "scope");
        }
        if (!isCurrent()) return;
        cancelAnchor();
        scrollListener?.("reveal");
        view.dispatch(transaction);
        view.focus();
      })();
      return true;
    },
    revealSelection: () => {
      if (
        destroyed ||
        view.composing ||
        view.state.field(typingStyleState, false)?.composing
      )
        return;
      headingRequest++;
      navigationEpoch++;
      cancelAnchor();
      scrollListener?.("reveal");
      view.dispatch({
        effects: EditorView.scrollIntoView(view.state.selection.main.head, {
          y: "center",
        }),
      });
      if (!focusPreviewCell(view)) view.focus();
    },
    revealPosition: (position) => {
      const anchor = Math.max(0, Math.min(position, view.state.doc.length));
      cancelAnchor();
      view.dispatch({
        selection: { anchor },
        scrollIntoView: true,
        userEvent: "select.outline",
      });
      view.focus();
    },
    revealHeading: navigateHeading,
    revealAdjacentHeading: navigateHeading,
    readHeadingLinks,
    insertImageReference: (markdownPath, suggestedAlt) => {
      const transaction = createMarkdownImageInsertionTransaction(
        view.state,
        markdownPath,
        suggestedAlt,
      );
      if (transaction === null) return false;
      view.dispatch(transaction);
      view.focus();
      return true;
    },
    setOutlineListener: (listener) => {
      view.plugin(outlineTrackerPlugin)?.setListener(listener);
    },
    isOutlineCurrent: (items) =>
      view.plugin(outlineTrackerPlugin)?.isCurrent(items) ?? false,
    setOutlineCollapsedItems: (items, update) => {
      view.plugin(outlineTrackerPlugin)?.setCollapsedItems(items, update);
    },
    setOutlineReadingAnchor: (anchor) => {
      view.plugin(outlineTrackerPlugin)?.setReadingAnchor(anchor);
    },
    setStatisticsListener: (listener) => {
      view.plugin(statisticsTrackerPlugin)?.setListener(listener);
    },
    setFormattingListener: (listener) => {
      view.plugin(formattingTrackerPlugin)?.setListener(listener);
    },
    setHistoryListener: (listener) => {
      view.plugin(historyTrackerPlugin)?.setListener(listener);
    },
    setWritingWidth,
    setWritingSpacing,
    setPreferences: updatePreferences,
    setMarkdownProfile: (nextProfile) => {
      if (nextProfile === profile) return;
      const anchor = getScrollAnchor();
      profile = nextProfile;
      view.dispatch({
        effects: [
          editorMarkdown.reconfigure(createEditorMarkdown(profile)),
          rendering.reconfigure(
            createEditorModeExtension(
              mode,
              options.complexRenderers,
              profile,
              options.resolveImageSource,
            ),
          ),
        ],
        annotations: Transaction.addToHistory.of(false),
      });
      scrollToAnchor(anchor);
    },
    getMode: () => mode,
    setMode: (nextMode) => {
      if (nextMode === mode) return;
      const anchor = getScrollAnchor();
      mode = nextMode;
      view.dispatch({
        effects: rendering.reconfigure(
          createEditorModeExtension(
            nextMode,
            options.complexRenderers,
            profile,
            options.resolveImageSource,
          ),
        ),
      });
      // A table-only document has no prose position where its preview can
      // remain inactive. Keep the canonical selection and expose the preview
      // until the user explicitly chooses a cell or the source control.
      if (nextMode === "hybrid" && view.state.selection.main.empty) {
        const block = syntaxTree(view.state).topNode.firstChild;
        if (
          block?.name === "Table" &&
          block.from === 0 &&
          block.to === view.state.doc.length
        ) {
          const line = view.state.doc.lineAt(view.state.selection.main.head);
          const cells = parseTableRow(line.text);
          const column = cells.findIndex(
            (cell) =>
              view.state.selection.main.head >= line.from + cell.from &&
              view.state.selection.main.head <= line.from + cell.to,
          );
          view.dispatch({
            effects: editPreviewCell.of({
              from: block.from,
              to: block.to,
              row: Math.max(0, line.number - 2),
              column: column < 0 ? Math.max(0, cells.length - 1) : column,
              idle: true,
            }),
          });
        }
      }
      scrollToAnchor(anchor);
    },
    destroy: () => {
      destroyed = true;
      linkLocations.clear();
      headingRequest++;
      scrollResizeObserver.disconnect();
      view.scrollDOM.removeEventListener("scroll", onScroll);
      view.contentDOM.removeEventListener("keydown", onNavigation);
      view.dom.removeEventListener("contextmenu", previewContextMenu, true);
      view.dom.removeEventListener("keydown", previewContextMenu, true);
      anchorGeneration++;
      anchorPending = false;
      finishAnchor = undefined;
      cancelAnimationFrame(anchorAnimation);
      for (const event of intentEvents)
        view.scrollDOM.removeEventListener(event, onScrollIntent);
      view.destroy();
    },
  };
}
