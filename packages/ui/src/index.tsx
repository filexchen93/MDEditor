import {
  useEffect,
  useLayoutEffect,
  useCallback,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent as ReactKeyboardEvent,
  type SyntheticEvent,
} from "react";
import {
  prepareOpenLinkSync,
  type OpenLinkSync,
  type OpenLinkSyncContext,
} from "./open-link-sync.js";

import {
  createUntitledSession,
  DocumentConflictError,
  type ApplicationDocumentPosition,
  type ApplicationSession,
  createWorkspaceRecoverySnapshot,
  decodeDocument,
  encodeDocument,
  isDirty,
  normalizeLineEndings,
  type DecodedDocument,
  type DocumentAdapter,
  type DocumentSession,
  type ExternalDocumentEvent,
  type OpenedDocumentFile,
  type OpenedWorkspace,
  type WorkspaceEntry,
  type WorkspaceImageInspection,
  type WorkspaceImageIssue,
  type WorkspaceSearchEvent,
  type WorkspaceSearchMatch,
  type WorkspaceSearchOptions,
  type WorkspaceDocumentMovePreview,
  type PandocStatus,
  type DocxReferenceTemplate,
  type ExportDocumentMetadata,
} from "@mdeditor/document-session";
import {
  createSourceEditor,
  createSourceSavePoint,
  readMarkdownHeadingLinks,
  deriveOutlineView,
  deriveOutlineSectionMoves,
  expandOutlineAncestors,
  markdownLinkForOutlineHeading,
  MAX_CUSTOM_WORDS,
  normalizeCustomWord,
  parseCustomWords,
  codeLanguageChoices,
  codeIndentWidths,
  parseCodeIndentWidth,
  reusableCodeLanguage,
  type ComplexBlockRenderers,
  type DocumentStatistics,
  type EditorMode,
  type EditorHistoryState,
  type MarkdownFormattingContext,
  type OutlineItem,
  type OutlineSectionTarget,
  type SourceEditor,
  type SourceLineColumn,
  type SourceLineColumnContext,
  type MarkdownImageTarget,
  type MarkdownLinkTarget,
  type MarkdownFootnoteTarget,
  type MarkdownAlertTarget,
  type MarkdownDocumentInformationTarget,
  type SourceScrollAnchor,
  type SourceLinkLocationOptions,
  type SourceSelectionMenuRequest,
  type ClipboardCopyFormat,
  type TableResizeTarget,
  type TableEditCommand,
  type CodeFenceInfoTarget,
  type CodeFenceRange,
  type DiagramEditTarget,
  type FormulaEditTarget,
  type FormulaSource,
  type DocumentSearchStatus,
} from "@mdeditor/editor-core";
import {
  compileDocumentCss,
  createDocxExportName,
  createHtmlExportName,
  createImageExportName,
  createMarkdownProfile,
  createSafeHtmlDocument,
  defaultMarkdownProfile,
  renderMarkdownToSafeHtml,
  readDocumentInformation,
  resolveSafeHtmlImageSources,
  resolveSafeHtmlMathExpressions,
  serializeSafeMathMl,
  resolveSafeHtmlMermaidDiagrams,
  resolveSafeHtmlResources,
  type ExportTheme,
  type HtmlExportStyle,
} from "@mdeditor/markdown";

import { renderMermaidToPng, renderSafeHtmlToPng } from "./image-export.js";
import { createPrintLayoutProbe, printSafeHtml } from "./print-export.js";
import { prepareSafeHtmlForDocx } from "./docx-export.js";
import { FeedbackControls } from "./feedback-controls.js";
import { CommandPalette } from "./command-palette.js";
import { QuickOpen } from "./quick-open.js";
import { GoToLine } from "./go-to-line.js";
import type { QuickOpenItem } from "./quick-open-model.js";
import { isImeComposing } from "./keyboard-composition.js";
import type { AppCommand } from "./command-model.js";
import { describeUnavailableCommand } from "./command-availability.js";
import { ImageOperations } from "./image-operations.js";
import { DocumentInformationEditor } from "./document-information-editor.js";
import { DocumentOutlineList } from "./document-outline-list.js";
import { focusOutlineHeading } from "./outline-navigation.js";
import { TextSnippetDialog } from "./text-snippet-dialog.js";
import { SymbolPicker } from "./symbol-picker.js";
import {
  changeTextSnippets,
  loadTextSnippets,
  parseTextSnippets,
  textSnippetLimits,
  textSnippetsStorageKey,
  type TextSnippet,
} from "./text-snippets.js";
import {
  AlertEditor,
  DiagramInsertion,
  SourcePreviewEditor,
  FootnoteEditor,
  LinkEditor,
  TableInsertion,
  TableResizing,
  CodeFenceLanguage,
} from "./writing-insertions.js";
import { PersonalDictionary } from "./personal-dictionary.js";
import { SplitPreview } from "./split-preview.js";
import { RenameDocument } from "./rename-document.js";
import {
  DocumentTabMenu,
  type DocumentTabAction,
} from "./document-tab-menu.js";
import { DocumentConflict } from "./document-conflict.js";
import { EditorToolbar } from "./editor-toolbar.js";
import {
  fullscreenShortcut,
  matchFullscreenShortcut,
  useWindowFullscreen,
  type WindowFullscreenAdapter,
} from "./window-fullscreen.js";
import { ToolbarCustomization } from "./toolbar-customization.js";
import {
  PluginManagerDialog,
  type PluginRunFeedback,
} from "./plugin-dialog.js";
import {
  getEffectivePluginGrant,
  installPluginPackage,
  loadPluginRegistry,
  savePluginRegistry,
  setPluginPermissions,
  uninstallPlugin,
  type PluginRegistryState,
} from "./plugin-registry.js";
import { runIsolatedPlugin } from "./plugin-runtime.js";
import type {
  PluginDocumentSnapshot,
  PluginEditRequest,
  PluginPermission,
} from "@mdeditor/plugin-api";
import {
  EditorSelectionMenu,
  type EditorSelectionAction,
} from "./editor-selection-menu.js";
import {
  createClipboardCommands,
  imageExtensionByMime,
  plainTextPasteAction,
  readWritingClipboard,
  readLinkAddressFromClipboard,
  writeWritingClipboard,
  writingClipboardActions,
  type WritingClipboardAction,
  formulaCopyActions,
  type FormulaCopyFormat,
  diagramImageActions,
  type DiagramImageAction,
} from "./clipboard-commands.js";
import {
  createFormattingCommands,
  createTableCommands,
  isHeadingAdjustmentAvailable,
  inlineMathUnavailableReason,
  tableFromTextUnavailableReason,
  linkToolbarActions,
  linkUnavailableReason,
  removeLinkUnavailableReason,
  type WritingFormatCommand,
  type WritingLinkCommand,
} from "./editor-toolbar-model.js";
import { getShortcutKey, matchWritingShortcut } from "./format-shortcuts.js";
import { ExportControls } from "./export-controls.js";
import { SectionPlacementDialog } from "./section-placement-dialog.js";
import { compareDocumentText, type DocumentDiffHunk } from "./document-diff.js";
import {
  installDocumentTheme,
  installTrustedDocumentCss,
  loadDocumentStyleLibrary,
  removeDocumentTheme,
  saveDocumentStyleLibrary,
} from "./document-styles.js";

import {
  formatShortcut,
  hasShortcutConflict,
  loadAppSettings,
  preferredCodeLanguage,
  matchShortcut,
  saveAppSettings,
  SHORTCUT_ACTIONS,
  SUPPORTED_SHORTCUTS,
  type AppSettings,
  type AutoSaveDelaySeconds,
  type ShortcutAction,
} from "./settings.js";
import {
  createWritingFontCommands,
  createWritingSpacingCommands,
  createWritingViewCommands,
  createWritingWidthCommands,
  editorFontSize,
  headingNavigationActions,
  matchHeadingNavigationShortcut,
  matchWritingFontShortcut,
  matchWritingViewShortcut,
  matchSelectionRevealShortcut,
  nextWritingFontSize,
  resolveWritingWidth,
  resolveWritingSpacing,
  writingLineHeights,
  writingParagraphGaps,
  writingSpacingFields,
  writingSpacingPresets,
  writingWhitespaceActions,
  writingWidthPresets,
  type WritingFontAction,
  type WritingSpacing,
  type WritingSpacingField,
  type WritingViewMode,
  type WritingWhitespaceMode,
  type WritingWidth,
} from "./writing-view-commands.js";
import {
  createWorkspaceState,
  findWorkspaceTabByPath,
  getActiveWorkspaceTab,
  workspaceReducer,
} from "./workspace.js";
import {
  WorkspaceFiles,
  type WorkspaceFilesHandle,
} from "./workspace-files.js";
import { rememberClosedFile } from "./closed-files.js";
import {
  type DocumentFindDirection,
  getDocumentFindShortcutLabels,
  matchDocumentFindShortcut,
  matchDocumentNavigationShortcut,
  getDocumentNavigationShortcutLabels,
  getDocumentBoundaryShortcutLabels,
} from "./document-navigation.js";
import {
  findWorkspaceDocumentEntry,
  findWorkspaceLinkDocument,
  relativeWorkspaceDocumentLink,
  workspaceDocumentLinkLabel,
  workspaceRelativeDocumentPath,
  workspaceImageReferenceMatches,
} from "./workspace-files-model.js";
import {
  documentPositionFromLineColumn,
  isMarkdownPath,
} from "./workspace-search-model.js";
import type { WorkspaceSearchPhase } from "./workspace-discovery.js";
import { EditMenu } from "./edit-menu.js";

const shortcutNames: Readonly<Record<ShortcutAction, string>> = {
  newDocument: "新建",
  openDocument: "打开",
  quickOpen: "快速打开",
  workspaceSearch: "全局搜索",
  jumpToLine: "跳转到行",
  toggleWorkspaceFiles: "切换工作区文件",
  reopenClosedFile: "重新打开关闭的文件",
  closeDocument: "关闭当前文档",
  saveDocument: "保存",
  saveDocumentAs: "另存为",
  toggleMode: "切换模式",
  toggleOutline: "切换大纲",
  commandPalette: "命令面板",
  copyMarkdown: "复制为 Markdown",
};
const noOutlineItems: readonly OutlineItem[] = [];
const noCollapsedOutlineItems: ReadonlySet<number> = new Set();

const WORKSPACE_IMAGE_EXTENSIONS = [
  ".avif",
  ".gif",
  ".jpeg",
  ".jpg",
  ".png",
  ".webp",
] as const;
const WORKSPACE_MARKDOWN_EXTENSIONS = [
  ".md",
  ".markdown",
  ".mdown",
  ".mkd",
] as const;

function isWorkspaceImageEntry(entry: WorkspaceEntry): boolean {
  if (entry.kind !== "file") return false;
  const name = entry.name.toLocaleLowerCase();
  return WORKSPACE_IMAGE_EXTENSIONS.some((extension) =>
    name.endsWith(extension),
  );
}

function isWorkspaceMarkdownEntry(entry: WorkspaceEntry): boolean {
  if (entry.kind !== "file") return false;
  const name = entry.name.toLocaleLowerCase();
  return WORKSPACE_MARKDOWN_EXTENSIONS.some((extension) =>
    name.endsWith(extension),
  );
}

const complexRenderers: ComplexBlockRenderers = {
  katex: async (context) => {
    const { renderKatex } = await import("@mdeditor/renderers/katex");
    if (!context.signal.aborted) renderKatex(context);
  },
  mermaid: async (context) => {
    const { renderMermaid } = await import("@mdeditor/renderers/mermaid");
    if (!context.signal.aborted) await renderMermaid(context);
  },
};

function importedImageFileName(file: File, index: number): string {
  const extension =
    imageExtensionByMime.get(file.type.toLocaleLowerCase()) ?? "png";
  const leaf = file.name.split(/[\\/]/u).at(-1) ?? "";
  const stem = leaf
    .replace(/\.[^.]*$/u, "")
    .replace(/[<>:"|?*]/gu, "-")
    .replace(/[. ]+$/u, "")
    .trim();
  const safeStem = Array.from(stem, (character) =>
    (character.codePointAt(0) ?? 0) <= 0x1f ? "-" : character,
  ).join("");
  return `${safeStem || `pasted-image-${index + 1}`}.${extension}`;
}

function isRelativeLocalImageSource(source: string): boolean {
  const candidate = source.trim();
  if (/^[a-z]:[\\/]/iu.test(candidate)) return true;
  return (
    candidate !== "" &&
    !candidate.startsWith("#") &&
    !candidate.startsWith("/") &&
    !candidate.startsWith("\\") &&
    !candidate.startsWith("//") &&
    !/^[a-z][a-z0-9+.-]*:/iu.test(candidate)
  );
}

const emptyDocumentHint = "输入 Markdown，例如：# 标题";
const typoraScriptProfile = createMarkdownProfile({ scriptDelimiters: true });

function writingMarkdownProfile(scriptDelimiters: boolean) {
  return scriptDelimiters ? typoraScriptProfile : defaultMarkdownProfile;
}

const initialDocument: DecodedDocument = {
  text: "",
  session: createUntitledSession("welcome"),
};

export interface AppShellProps {
  readonly documentAdapter?: DocumentAdapter;
  readonly windowFullscreen?: WindowFullscreenAdapter;
  readonly confirmAction?: (message: string) => boolean | Promise<boolean>;
  readonly appVersion?: string;
}

function confirmInBrowser(message: string): boolean {
  return window.confirm(message);
}

interface WorkspaceEditor {
  readonly editor: SourceEditor;
  readonly host: HTMLDivElement;
}

function getDocumentName(path: string | null): string {
  if (path === null) return "未命名";
  return path.split(/[\\/]/).at(-1) || path;
}

function displayLocalPath(path: string): string {
  return path.replace(/^\\\\\?\\UNC\\/iu, "\\\\").replace(/^\\\\\?\\/u, "");
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function pathIsWithinWorkspaceEntry(
  path: string,
  root: string,
  relativePath: string,
): boolean {
  const normalize = (value: string) =>
    value.replaceAll("\\", "/").replace(/\/+$/u, "");
  const normalizedRoot = normalize(root);
  const normalizedPath = normalize(path);
  const entryPath = `${normalizedRoot}/${normalize(relativePath).replace(/^\/+/, "")}`;
  const caseInsensitive = /^[a-z]:\//iu.test(normalizedRoot);
  const candidate = caseInsensitive
    ? normalizedPath.toLocaleLowerCase()
    : normalizedPath;
  const entry = caseInsensitive ? entryPath.toLocaleLowerCase() : entryPath;
  return candidate === entry || candidate.startsWith(`${entry}/`);
}

function getSystemExportTheme(): ExportTheme {
  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "paper";
}

function subscribeSystemTheme(onChange: () => void): () => void {
  const preference = window.matchMedia("(prefers-color-scheme: dark)");
  preference.addEventListener("change", onChange);
  return () => preference.removeEventListener("change", onChange);
}

const compactWorkspaceQuery = "(max-width: 640px)";

function getCompactWorkspace(): boolean {
  return window.matchMedia(compactWorkspaceQuery).matches;
}

function subscribeCompactWorkspace(onChange: () => void): () => void {
  const media = window.matchMedia(compactWorkspaceQuery);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

function downloadHtml(html: string, suggestedName: string): void {
  const url = URL.createObjectURL(
    new Blob([html], { type: "text/html;charset=utf-8" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = suggestedName;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function downloadPng(bytes: Uint8Array, suggestedName: string): void {
  const ownedBytes = new Uint8Array(bytes.byteLength);
  ownedBytes.set(bytes);
  const url = URL.createObjectURL(
    new Blob([ownedBytes.buffer], { type: "image/png" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = suggestedName;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function documentSearchFeedback(
  status: DocumentSearchStatus | undefined,
): string {
  switch (status?.kind) {
    case "invalid":
      return "正则表达式无效";
    case "pending":
      return "正在统计…";
    case "unavailable":
      return "暂无法统计匹配数";
    case "matches": {
      if (!status.total) return "无匹配";
      const total =
        status.total.toLocaleString("zh-CN") + (status.truncated ? "+" : "");
      return status.active === null
        ? `共 ${total} 处`
        : `第 ${status.active} / ${total} 处`;
    }
    default:
      return "";
  }
}

type LinkLocation = {
  readonly documentId: string;
  readonly owner: SourceEditor;
  readonly position: ReturnType<SourceEditor["captureLinkLocation"]>;
};
type LinkJump = {
  readonly origin: LinkLocation;
  readonly destination: LinkLocation;
};
type LinkDirection = "back" | "forward";

function disposeLinkJump({ origin, destination }: LinkJump) {
  origin.position.dispose();
  destination.position.dispose();
}

function linkLocationInDirection(jump: LinkJump, direction: LinkDirection) {
  return direction === "back" ? jump.origin : jump.destination;
}

export function AppShell({
  documentAdapter,
  windowFullscreen,
  confirmAction = confirmInBrowser,
  appVersion = "开发版",
}: AppShellProps) {
  const editorHost = useRef<HTMLDivElement>(null);
  const editorToolbar = useRef<HTMLDivElement>(null);
  const splitPreviewPane = useRef<HTMLElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const replacementInput = useRef<HTMLInputElement>(null);
  const splitExportRef = useRef<() => Promise<string>>(() =>
    Promise.resolve(""),
  );
  const documentThemeInput = useRef<HTMLInputElement>(null);
  const trustedDocumentCssInput = useRef<HTMLInputElement>(null);
  const editor = useRef<SourceEditor | null>(null);
  const copyRequestId = useRef(0);
  const diagramSaveRequestId = useRef(0);
  const editors = useRef(new Map<string, WorkspaceEditor>());
  const pendingTabFocusId = useRef<string | null>(null);
  const pendingReveal = useRef<{
    readonly documentId: string;
    readonly position: number;
  } | null>(null);
  const readyPositionReveal = useRef<{
    readonly editor: SourceEditor;
    readonly host: HTMLElement;
    readonly position: number;
  } | null>(null);
  const activeWorkspaceSearch = useRef<string | null>(null);
  const linkNavigationBusy = useRef(false);
  const linkHistory = useRef<Record<LinkDirection, LinkJump[]>>({
    back: [],
    forward: [],
  });
  const pendingLinkJump = useRef<{
    readonly origin: LinkLocation | null;
    readonly documentId: string;
    readonly fragment: string | null;
  } | null>(null);
  const finishLinkJumpRef = useRef(finishLinkJump);
  const pendingLinkRestore = useRef<{
    readonly location: LinkLocation;
    readonly direction: LinkDirection;
  } | null>(null);
  const restoreLinkLocationRef = useRef(restoreLinkLocation);
  const [, refreshLinkHistory] = useState(0);
  const [previewLinkReturn, setPreviewLinkReturn] = useState<{
    readonly documentId: string;
    readonly anchor: SourceScrollAnchor;
  } | null>(null);
  const headingNavigationRequest = useRef(0);
  const imageImportBusy = useRef(false);
  const nativeImageDropQueue = useRef<Promise<void>>(Promise.resolve());
  const activateMarkdownLinkRef = useRef(activateMarkdownLink);
  const resolveWorkspaceImageRef = useRef(resolveWorkspaceImage);
  const importWorkspaceImageFilesRef = useRef(importWorkspaceImageFiles);
  const importNativeDroppedImageRef = useRef(importNativeDroppedImage);
  const pendingTexts = useRef(
    new Map<string, string>([[initialDocument.session.id, ""]]),
  );
  const pendingPositions = useRef(
    new Map<string, ApplicationDocumentPosition>(),
  );
  const [applicationSessionWritable, setApplicationSessionWritable] =
    useState(false);
  const applicationSessionOperations = useRef<Promise<void>>(Promise.resolve());
  const lastApplicationSessionSignature = useRef<string | null>(null);
  const recoveryCheckStarted = useRef(false);
  const startupOpenStarted = useRef(false);
  const acceptExternalDocumentRef = useRef<
    (event: ExternalDocumentEvent) => void
  >(() => {});
  const recoveryWritable = useRef(documentAdapter === undefined);
  const recoveryOperations = useRef<Promise<void>>(Promise.resolve());
  const recoveryWritePending = useRef(false);
  const lastRecoverySignature = useRef<string | null>(null);
  const autoSavePausedDocuments = useRef(new Set<string>());
  const autoSaveInFlight = useRef(false);
  const [workspace, dispatchWorkspace] = useReducer(
    workspaceReducer,
    initialDocument.session,
    createWorkspaceState,
  );
  const workspaceRef = useRef(workspace);
  const pendingDocumentCloses = useRef(new Set<string>());
  const closingFileReleases = useRef(new Map<string, Promise<void>>());
  const [closedFilePaths, setClosedFilePaths] = useState<readonly string[]>([]);
  const closedFilePathsRef = useRef(closedFilePaths);
  function updateClosedFilePaths(paths: readonly string[]) {
    closedFilePathsRef.current = paths;
    setClosedFilePaths(paths);
  }
  const [standbyDocumentId, setStandbyDocumentId] = useState<string | null>(
    initialDocument.session.id,
  );
  const standbyDocumentIdRef = useRef<string | null>(
    initialDocument.session.id,
  );
  function updateStandbyDocumentId(id: string | null) {
    standbyDocumentIdRef.current = id;
    setStandbyDocumentId(id);
  }
  const [recoveryStatus, setRecoveryStatus] = useState<
    "checking" | "ready" | "unavailable"
  >(() => (documentAdapter === undefined ? "ready" : "checking"));
  const recoveryReady = recoveryStatus !== "checking";
  const [recentDocuments, setRecentDocuments] = useState<readonly string[]>([]);
  const [recentWorkspaces, setRecentWorkspaces] = useState<readonly string[]>(
    [],
  );
  const [folderWorkspace, setFolderWorkspace] =
    useState<OpenedWorkspace | null>(null);
  const folderWorkspaceRef = useRef(folderWorkspace);
  const workspaceFileTree = useRef<WorkspaceFilesHandle>(null);
  const compactWorkspace = useSyncExternalStore(
    subscribeCompactWorkspace,
    getCompactWorkspace,
  );
  const [workspaceFilesVisibility, setWorkspaceFilesVisibility] = useState<
    "visible" | "hidden" | "collapsed-on-compact"
  >("visible");
  const workspaceFilesHidden =
    workspaceFilesVisibility === "hidden" ||
    (compactWorkspace && workspaceFilesVisibility === "collapsed-on-compact");
  const workspaceFilesOverlayOpen =
    compactWorkspace && folderWorkspace !== null && !workspaceFilesHidden;
  const focusWorkspaceFiles = useRef(false);
  useLayoutEffect(() => {
    if (!workspaceFilesHidden && focusWorkspaceFiles.current) {
      focusWorkspaceFiles.current = false;
      document.getElementById("workspace-files")?.focus();
    }
  }, [folderWorkspace?.root, workspaceFilesHidden]);
  const [workspaceSearchFocusRequest, setWorkspaceSearchFocusRequest] =
    useState(0);
  const [workspaceSearchAvailable, setWorkspaceSearchAvailable] =
    useState(false);
  const [workspaceSearchState, setWorkspaceSearchState] = useState<{
    readonly phase: WorkspaceSearchPhase;
    readonly matches: readonly WorkspaceSearchMatch[];
    readonly truncated: boolean;
  }>({ phase: "idle", matches: [], truncated: false });
  const folderWorkspaceRoot = folderWorkspace?.root ?? null;
  const [settings, setSettings] = useState(loadAppSettings);
  const resolvedCodeLanguage = preferredCodeLanguage(settings);
  const rememberCodeLanguageRef = useRef<(info: string) => void>(() => {});
  const [textSnippets, setTextSnippets] = useState(loadTextSnippets);
  useEffect(() => {
    const read = (event: StorageEvent) => {
      if (event.key === textSnippetsStorageKey || event.key === null)
        setTextSnippets(loadTextSnippets());
    };
    window.addEventListener("storage", read);
    return () => window.removeEventListener("storage", read);
  }, []);
  const systemExportTheme = useSyncExternalStore(
    subscribeSystemTheme,
    getSystemExportTheme,
  );
  const exportTheme =
    settings.theme === "system" ? systemExportTheme : settings.theme;
  const reservedWritingShortcuts = useMemo(
    () => Object.values(settings.shortcuts),
    [settings.shortcuts],
  );
  const [settingsSection, setSettingsSection] = useState<
    "appearance" | "writing" | "shortcuts" | "about"
  >("appearance");
  const [documentStyleLibrary, setDocumentStyleLibrary] = useState(
    loadDocumentStyleLibrary,
  );
  const [trustedCssAcknowledged, setTrustedCssAcknowledged] = useState(false);
  const [editorMode, setEditorMode] = useState<EditorMode>("hybrid");
  const contextSelectionIntent = useRef(0);
  const [viewLayout, setViewLayout] = useState<"single" | "split">("single");
  const viewLayoutRef = useRef(viewLayout);
  const pendingLayoutAnchor = useRef<{
    readonly editor: SourceEditor;
    readonly anchor: SourceScrollAnchor;
  } | null>(null);
  useLayoutEffect(() => {
    viewLayoutRef.current = viewLayout;
    const pending = pendingLayoutAnchor.current;
    pendingLayoutAnchor.current = null;
    if (pending !== null && pending.editor === editor.current)
      pending.editor.scrollToAnchor(pending.anchor);
  }, [viewLayout]);
  const changeViewLayout = useCallback(
    (next: "single" | "split") => {
      if (next === viewLayoutRef.current) return;
      contextSelectionIntent.current++;
      const sourceEditor = editor.current;
      const reveal = readyPositionReveal.current;
      const selection = sourceEditor?.getSelection();
      const keepReveal =
        reveal !== null &&
        reveal.editor === sourceEditor &&
        selection?.anchor === reveal.position &&
        selection.head === reveal.position &&
        reveal.host.contains(document.activeElement);
      const anchor = keepReveal ? undefined : sourceEditor?.getScrollAnchor();
      pendingLayoutAnchor.current =
        sourceEditor !== null && anchor !== undefined
          ? { editor: sourceEditor, anchor }
          : null;
      viewLayoutRef.current = next;
      setViewLayout(next);
      // React can batch a round trip back to its existing layout. A command may
      // already have applied the intermediate editor mode in the same task.
      if (next === viewLayout) {
        pendingLayoutAnchor.current = null;
        sourceEditor?.setMode(
          next === "split" ? "source" : editorModeRef.current,
        );
      }
    },
    [viewLayout],
  );
  const [splitPreviewHtml, setSplitPreviewHtml] = useState("");
  const [splitPreviewIdentity, setSplitPreviewIdentity] = useState<{
    documentId: string;
    revision: number;
  } | null>(null);
  const [previewPositions] = useState(
    () => new Map<string, SourceScrollAnchor>(),
  );
  const getSourceEditor = useCallback(() => editor.current, []);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [toolbarCustomizationOpen, setToolbarCustomizationOpen] =
    useState(false);
  const [pluginRegistry, setPluginRegistry] = useState<PluginRegistryState>(
    () => loadPluginRegistry(),
  );
  const [pluginManagerOpen, setPluginManagerOpen] = useState(false);
  const [runningPluginId, setRunningPluginId] = useState<string | null>(null);
  const [quickOpenVisible, setQuickOpenVisible] = useState(false);
  const [lineJump, setLineJump] = useState<{
    readonly documentId: string;
    readonly initial: SourceLineColumnContext;
  } | null>(null);
  const quickOpenReturnFocus = useRef<HTMLElement | null>(null);
  const closeQuickOpen = useCallback(() => {
    setQuickOpenVisible(false);
    const previous = quickOpenReturnFocus.current;
    quickOpenReturnFocus.current = null;
    if (previous?.isConnected && previous.getClientRects().length > 0)
      previous.focus();
    else editor.current?.focus();
  }, []);
  const [renameDocumentTarget, setRenameDocumentTarget] = useState<{
    documentId: string;
    path: string;
  } | null>(null);
  const [renameDocumentError, setRenameDocumentError] = useState<string | null>(
    null,
  );
  const [tabMenu, setTabMenu] = useState<{
    documentId: string;
    x: number;
    y: number;
  } | null>(null);
  type SelectionMenu = SourceSelectionMenuRequest & {
    readonly documentId: string;
    readonly owner: SourceEditor;
  };
  const [selectionMenu, setSelectionMenu] = useState<SelectionMenu | null>(
    null,
  );
  const selectionMenuRef = useRef<SelectionMenu | null>(null);
  const selectionMenuEpoch = useRef(0);
  const closeSelectionMenu = useCallback((restoreFocus: boolean) => {
    const current = selectionMenuRef.current;
    selectionMenuRef.current = null;
    setSelectionMenu(null);
    if (
      restoreFocus &&
      current?.isCurrent() &&
      editor.current === current.owner
    ) {
      const trigger = current.table?.keyboardTrigger;
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
      else current.owner.focus();
    }
  }, []);
  const [documentConflicts, setDocumentConflicts] = useState<
    Record<string, { path: string; message: string }>
  >({});
  const [conflictTarget, setConflictTarget] = useState<{
    documentId: string;
    path: string;
  } | null>(null);
  const [conflictDisk, setConflictDisk] = useState<DecodedDocument | null>(
    null,
  );
  const [conflictLoading, setConflictLoading] = useState(false);
  const [conflictError, setConflictError] = useState<string | null>(null);
  const conflictRequest = useRef(0);
  const [editorGeneration, setEditorGeneration] = useState(0);
  const [imageOperations, setImageOperations] = useState<{
    documentId: string;
    target: MarkdownImageTarget;
  } | null>(null);
  const [writingInsertion, setWritingInsertion] = useState<{
    documentId: string;
    editor: SourceEditor;
    text: string;
    selection: { anchor: number; head: number };
    link: MarkdownLinkTarget | null;
    clipboardLinkAddress?: Promise<string | null>;
    footnote: MarkdownFootnoteTarget | null;
    initiallyReuseFootnote: boolean;
    alert: MarkdownAlertTarget | null;
    information: MarkdownDocumentInformationTarget | null;
    tableResize: TableResizeTarget | null;
    codeLanguage: CodeFenceInfoTarget | null;
    diagramEdit: DiagramEditTarget | null;
    formulaEdit: FormulaEditTarget | null;
    kind:
      | "link"
      | "table"
      | "diagram"
      | "diagramEdit"
      | "formulaEdit"
      | "alert"
      | "footnote"
      | "documentInfo"
      | "tableResize"
      | "codeLanguage"
      | "textSnippets"
      | "writingSymbols";
  } | null>(null);
  const [sectionPlacement, setSectionPlacement] = useState<{
    documentId: string;
    editor: SourceEditor;
    items: readonly OutlineItem[];
    source: OutlineItem;
    targets: readonly OutlineSectionTarget[];
    trigger: HTMLButtonElement | null;
  } | null>(null);
  const tableResizeRequestRef = useRef<
    (documentId: string, owner: SourceEditor) => void
  >(() => {});
  const codeLanguageRequestRef = useRef<
    (documentId: string, owner: SourceEditor, range: CodeFenceRange) => void
  >(() => {});
  const editLinkRequestRef = useRef<
    (
      documentId: string,
      owner: SourceEditor,
      target: MarkdownLinkTarget,
    ) => void
  >(() => {});
  const addCustomWordRef = useRef<(word: string) => boolean>(() => false);
  const handleAddCustomWord = useCallback((word: string) => {
    addCustomWordRef.current(word);
  }, []);
  const [splitPreviewError, setSplitPreviewError] = useState<string | null>(
    null,
  );
  const [searchFocusRequest, setSearchFocusRequest] = useState<{
    field: "find" | "replace";
  } | null>(null);
  const searchOpen = searchFocusRequest !== null;
  const replaceOpen = searchFocusRequest?.field === "replace";
  const [searchQuery, setSearchQuery] = useState("");
  const [replacement, setReplacement] = useState("");
  const [searchStatus, setSearchStatus] = useState<{
    documentId: string;
    status: DocumentSearchStatus;
    scoped: boolean;
  } | null>(null);
  const [searchOptions, setSearchOptions] = useState({
    caseSensitive: false,
    wholeWord: false,
    regularExpression: false,
    literalSelection: false,
  });
  const openDocumentSearch = useCallback(
    (field: "find" | "replace" = "find", fromSelection = false) => {
      const selected = fromSelection
        ? editor.current?.getSearchSelection()
        : null;
      if (selected) {
        setSearchQuery(selected);
        setSearchOptions((options) => ({
          ...options,
          wholeWord: false,
          regularExpression: false,
          literalSelection: true,
        }));
      }
      // A new request must focus the field even when the panel is already open.
      setSearchFocusRequest({ field });
    },
    [],
  );
  const closeDocumentSearch = useCallback(() => {
    setSearchFocusRequest(null);
    setSearchStatus(null);
    editor.current?.focus();
  }, []);
  const settingsRef = useRef(settings);
  const editorModeRef = useRef(editorMode);
  const changeEditorMode = useCallback(
    (mode: EditorMode) => {
      if (mode !== editorModeRef.current) contextSelectionIntent.current++;
      editorModeRef.current = mode;
      setEditorMode(mode);
      if (mode === editorMode)
        editor.current?.setMode(
          viewLayoutRef.current === "split" ? "source" : mode,
        );
      const reveal = readyPositionReveal.current;
      const selection = reveal?.editor.getSelection();
      if (
        reveal !== null &&
        reveal.editor === editor.current &&
        selection?.anchor === reveal.position &&
        selection.head === reveal.position &&
        reveal.host.contains(document.activeElement)
      ) {
        if (pendingLayoutAnchor.current?.editor === reveal.editor)
          pendingLayoutAnchor.current = null;
        // A mode chosen in the same task must keep the pending position reveal,
        // including when React batches a switch back to its existing mode value.
        reveal.editor.setMode(mode);
        reveal.editor.revealPosition(reveal.position);
      }
    },
    [editorMode],
  );
  const [outlineOpen, setOutlineOpen] = useState(false);
  const outlineVisible =
    outlineOpen &&
    (!compactWorkspace || folderWorkspaceRoot === null || workspaceFilesHidden);
  const showOutline = useCallback(() => {
    if (compactWorkspace && folderWorkspaceRoot !== null) {
      setWorkspaceFilesVisibility((visibility) =>
        visibility === "hidden" ? visibility : "collapsed-on-compact",
      );
    }
    setOutlineOpen(true);
  }, [compactWorkspace, folderWorkspaceRoot]);
  const toggleOutline = useCallback(() => {
    if (outlineVisible) setOutlineOpen(false);
    else showOutline();
  }, [outlineVisible, showOutline]);
  const outlinePanel = useRef<HTMLElement>(null);
  const outlineMarkedHeading = useRef<HTMLElement | null>(null);
  const [outlineState, setOutlineState] = useState<{
    readonly documentId: string;
    readonly items: readonly OutlineItem[];
    readonly current: OutlineItem | null;
    readonly collapsed: ReadonlySet<number>;
  } | null>(null);
  const [pendingOutlineReveal, setPendingOutlineReveal] = useState<{
    readonly documentId: string;
    readonly editor: SourceEditor;
  } | null>(null);
  const [outlineFilter, setOutlineFilter] = useState("");
  const [statisticsState, setStatisticsState] = useState<{
    readonly documentId: string;
    readonly statistics: DocumentStatistics;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [formattingState, setFormattingState] = useState<{
    readonly documentId: string;
    readonly context: MarkdownFormattingContext;
    readonly hasLinkDestination: boolean;
    readonly hasRemovableLink: boolean;
  } | null>(null);
  const [historyState, setHistoryState] = useState<{
    readonly documentId: string;
    readonly history: EditorHistoryState;
  } | null>(null);
  const [notice, setNotice] = useState<
    | string
    | {
        readonly documentId: string;
        readonly revision: number;
        readonly path: string;
        readonly diskFingerprint: string;
      }
    | null
  >(null);
  const onFullscreenError = useCallback((error: unknown) => {
    setNotice(`切换全屏失败：${getErrorMessage(error)}`);
  }, []);
  const {
    active: fullscreen,
    changing: changingFullscreen,
    supported: fullscreenSupported,
    toggle: toggleFullscreen,
  } = useWindowFullscreen(windowFullscreen, onFullscreenError);
  const focusEditorToolbar = useCallback(() => {
    const toolbar = editorToolbar.current;
    if (!toolbar || toolbar.contains(document.activeElement)) return;
    toolbar
      .querySelector<HTMLElement>('[data-toolbar-index][tabindex="0"]')
      ?.focus();
  }, []);
  const focusSplitPreview = useCallback(() => {
    splitPreviewPane.current
      ?.querySelector("iframe")
      ?.focus({ preventScroll: true });
  }, []);
  const focusEditor = useCallback(() => editor.current?.focus(), []);
  const isWorkspaceLinkAddress = useCallback(
    (documentId: string, address: string) => {
      const workspace = folderWorkspaceRef.current;
      if (workspace === null) return false;
      const tab = workspaceRef.current.tabs.find(({ id }) => id === documentId);
      const source = findWorkspaceDocumentEntry(
        workspace,
        tab?.session.path ?? null,
      );
      return (
        source !== undefined &&
        findWorkspaceLinkDocument(workspace, source.relativePath, address) !==
          undefined
      );
    },
    [],
  );
  const captureLinkLocation = useCallback(
    (
      documentId: string,
      options?: SourceLinkLocationOptions,
    ): LinkLocation | null => {
      const owner = editors.current.get(documentId)?.editor;
      return owner && workspaceRef.current.activeId === documentId
        ? {
            documentId,
            owner,
            position: owner.captureLinkLocation(options),
          }
        : null;
    },
    [],
  );
  const loadWorkspaceHeadings = useCallback(
    async (
      root: string,
      relativePath: string,
      stillWanted: () => boolean,
      currentFragment?: string,
    ) => {
      const source = editor.current;
      const activeId = workspaceRef.current.activeId;
      const profile = writingMarkdownProfile(
        settingsRef.current.scriptDelimiters,
      );
      const isCurrentContext = () =>
        editor.current === source &&
        workspaceRef.current.activeId === activeId &&
        folderWorkspaceRef.current?.root === root &&
        profile ===
          writingMarkdownProfile(settingsRef.current.scriptDelimiters);
      const isCurrent = () => stillWanted() && isCurrentContext();
      async function readTargetText() {
        const tab = workspaceRef.current.tabs.find(
          ({ session }) =>
            workspaceRelativeDocumentPath(root, session.path) === relativePath,
        );
        if (tab) {
          const draft =
            editors.current.get(tab.id)?.editor.getText() ??
            pendingTexts.current.get(tab.id);
          if (draft !== undefined) return normalizeLineEndings(draft, "\n");
        }
        if (!documentAdapter) return null;
        const opened = await documentAdapter.readWorkspaceDocument(
          root,
          relativePath,
        );
        return normalizeLineEndings(
          decodeDocument(opened.bytes, {
            id: "workspace-heading",
            path: opened.path,
          }).text,
          "\n",
        );
      }
      if (!source || !isCurrent()) return null;
      const text = await readTargetText();
      if (text === null || !isCurrent()) return null;
      const headings = await readMarkdownHeadingLinks(
        text,
        profile,
        isCurrent,
        currentFragment,
      );
      if (headings === null || !isCurrent()) return null;
      const confirm = async (wanted: () => boolean) => {
        // The picker unmounts after a choice, so confirmation has its own lifetime.
        const valid = () => wanted() && !busyRef.current && isCurrentContext();
        if (!valid()) return false;
        return (await readTargetText()) === text && valid();
      };
      return headings.map((heading) => ({ ...heading, confirm }));
    },
    [documentAdapter],
  );
  const hasLinkLocation = useCallback(
    ({ documentId, owner }: LinkLocation) =>
      workspaceRef.current.tabs.some(({ id }) => id === documentId) &&
      editors.current.get(documentId)?.editor === owner,
    [],
  );
  const rememberLinkJump = useCallback(
    (origin: LinkLocation | null, destination: LinkLocation | null) => {
      if (!origin || !destination || !hasLinkLocation(origin)) {
        origin?.position.dispose();
        destination?.position.dispose();
        return;
      }
      const { back, forward } = linkHistory.current;
      for (const jump of forward.splice(0)) disposeLinkJump(jump);
      back.push({ origin, destination });
      const expired = back.length > 32 ? back.shift() : undefined;
      if (expired) disposeLinkJump(expired);
      refreshLinkHistory((version) => version + 1);
    },
    [hasLinkLocation],
  );
  const rememberPreviewLinkJump = useCallback(
    (
      documentId: string,
      origin: SourceScrollAnchor,
      destination: SourceScrollAnchor,
    ) => {
      rememberLinkJump(
        captureLinkLocation(documentId, { preview: origin }),
        captureLinkLocation(documentId, { preview: destination }),
      );
    },
    [captureLinkLocation, rememberLinkJump],
  );
  const clearPreviewLinkReturn = useCallback((anchor: SourceScrollAnchor) => {
    setPreviewLinkReturn((pending) =>
      pending?.anchor === anchor ? null : pending,
    );
  }, []);
  const openPreviewLink = useCallback(
    (documentId: string, target: string, anchor?: SourceScrollAnchor) => {
      if (
        workspaceRef.current.activeId === documentId &&
        !busyRef.current &&
        !editor.current?.isComposing() &&
        !document.querySelector("dialog[open]")
      )
        void activateMarkdownLinkRef.current(documentId, target, anchor);
    },
    [],
  );
  const handleViewKey = useCallback(
    (event: KeyboardEvent, fromPreview = false) => {
      if (
        (event.key === "F10" ||
          (event.key === "F6" &&
            splitPreviewPane.current?.querySelector("iframe"))) &&
        !event.ctrlKey &&
        !event.altKey &&
        !event.shiftKey &&
        !event.metaKey &&
        (fromPreview ||
          (event.target instanceof HTMLElement &&
            event.target.closest(
              ".editor-document-host, .editor-toolbar, .split-preview",
            ))) &&
        !isImeComposing(event) &&
        !editor.current?.isComposing() &&
        !document.querySelector("dialog[open]")
      ) {
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) {
          if (event.key === "F10") focusEditorToolbar();
          else if (
            fromPreview ||
            (event.target instanceof HTMLElement &&
              event.target.closest(".split-preview"))
          )
            focusEditor();
          else focusSplitPreview();
        }
        return true;
      }
      if (!fullscreenSupported || !matchFullscreenShortcut(event)) return false;
      event.preventDefault();
      event.stopPropagation();
      if (
        !event.repeat &&
        !isImeComposing(event) &&
        !editor.current?.isComposing() &&
        !document.querySelector("dialog[open]")
      )
        void toggleFullscreen();
      return true;
    },
    [
      focusEditor,
      focusEditorToolbar,
      focusSplitPreview,
      fullscreenSupported,
      toggleFullscreen,
    ],
  );
  const [pandocStatus, setPandocStatus] = useState<PandocStatus | null>(null);
  const [docxReference, setDocxReference] =
    useState<DocxReferenceTemplate | null>(null);
  const [docxReferenceLoading, setDocxReferenceLoading] = useState(false);
  const [docxReferenceError, setDocxReferenceError] = useState<string | null>(
    null,
  );
  const activeTab = getActiveWorkspaceTab(workspace);
  const activeDocumentId = activeTab.id;
  const hasSplitPreview =
    viewLayout === "split" &&
    splitPreviewError === null &&
    splitPreviewHtml !== "" &&
    splitPreviewIdentity?.documentId === activeDocumentId;
  const canMoveInLinkHistory = (direction: LinkDirection) =>
    !busy &&
    recoveryReady &&
    linkHistory.current[direction].some((jump) => {
      const { documentId, owner } = linkLocationInDirection(jump, direction);
      return (
        workspace.tabs.some(({ id }) => id === documentId) &&
        editors.current.get(documentId)?.editor === owner
      );
    });
  const canReturnFromLink = canMoveInLinkHistory("back");
  const canGoForwardToLink = canMoveInLinkHistory("forward");
  useEffect(() => {
    setPreviewLinkReturn((pending) =>
      viewLayout === "split" && pending?.documentId === activeDocumentId
        ? pending
        : null,
    );
  }, [activeDocumentId, viewLayout]);

  function restoreLinkLocation(
    location: LinkLocation,
    direction: LinkDirection,
  ) {
    headingNavigationRequest.current++;
    pendingReveal.current = null;
    readyPositionReveal.current = null;
    pendingPositions.current.delete(location.documentId);
    const anchor = location.position.restore();
    if (anchor !== undefined) {
      changeViewLayout("split");
      changeEditorMode("source");
      pendingLayoutAnchor.current = null;
      setPreviewLinkReturn({ documentId: location.documentId, anchor });
    } else setPreviewLinkReturn(null);
    setNotice(direction === "back" ? "已返回链接来源。" : "已前往链接目的地。");
  }
  useLayoutEffect(() => {
    restoreLinkLocationRef.current = restoreLinkLocation;
    finishLinkJumpRef.current = finishLinkJump;
  });

  function moveInLinkHistory(direction: LinkDirection) {
    if (
      !recoveryReady ||
      busyRef.current ||
      linkNavigationBusy.current ||
      pendingLinkJump.current !== null ||
      pendingLinkRestore.current !== null ||
      editor.current?.isComposing()
    )
      return;
    const history = linkHistory.current[direction];
    let jump = history.pop();
    while (jump && !hasLinkLocation(linkLocationInDirection(jump, direction))) {
      disposeLinkJump(jump);
      jump = history.pop();
    }
    refreshLinkHistory((version) => version + 1);
    if (!jump) return;
    linkHistory.current[direction === "back" ? "forward" : "back"].push(jump);
    const location = linkLocationInDirection(jump, direction);
    if (workspaceRef.current.activeId === location.documentId)
      restoreLinkLocation(location, direction);
    else {
      pendingLinkRestore.current = { location, direction };
      dispatchWorkspace({ type: "activate", id: location.documentId });
    }
  }
  const returnFromLink = () => moveInLinkHistory("back");
  const goForwardToLink = () => moveInLinkHistory("forward");
  useLayoutEffect(() => {
    selectionMenuEpoch.current++;
    if (selectionMenuRef.current) closeSelectionMenu(false);
  }, [
    activeDocumentId,
    editorGeneration,
    editorMode,
    viewLayout,
    closeSelectionMenu,
  ]);
  const currentSearchStatus =
    searchStatus?.documentId === activeDocumentId
      ? searchStatus.status
      : undefined;
  const searchScoped =
    searchStatus?.documentId === activeDocumentId &&
    searchStatus.scoped === true;
  const searchFeedback = documentSearchFeedback(currentSearchStatus);
  const activeTabIndex = workspace.tabs.findIndex(
    ({ id }) => id === activeDocumentId,
  );
  const session = activeTab.session;
  const activeWorkspaceEntry = useMemo(
    () => findWorkspaceDocumentEntry(folderWorkspace, session.path),
    [folderWorkspace, session.path],
  );
  const tabMenuWorkspaceEntry =
    tabMenu === null
      ? undefined
      : findWorkspaceDocumentEntry(
          folderWorkspace,
          workspace.tabs.find(({ id }) => id === tabMenu.documentId)?.session
            .path ?? null,
        );
  // A save acknowledgement describes one document at completion. Later edits
  // expire it even if undo returns to the saved text. Other notices stay visible.
  const visibleNotice =
    notice === null || typeof notice === "string"
      ? notice
      : notice.documentId === activeDocumentId &&
          notice.revision === session.currentRevision &&
          notice.path === session.path &&
          notice.diskFingerprint === session.diskFingerprint
        ? isDirty(session)
          ? "已保存较早版本，当前修改尚未保存"
          : "已安全保存"
        : null;
  const activeDocumentTheme =
    documentStyleLibrary.themes.find(
      ({ id }) => id === settings.documentThemeId,
    ) ?? null;
  const activeTrustedDocumentCss = settings.trustedDocumentCssEnabled
    ? documentStyleLibrary.trustedCss
    : null;
  const compiledDocumentStyles = useMemo(
    () =>
      [
        activeDocumentTheme === null
          ? ""
          : compileDocumentCss(activeDocumentTheme.css, "editor", "theme"),
        activeTrustedDocumentCss === null
          ? ""
          : compileDocumentCss(
              activeTrustedDocumentCss.css,
              "editor",
              "trusted",
            ),
      ]
        .filter((css) => css !== "")
        .join("\n"),
    [activeDocumentTheme, activeTrustedDocumentCss],
  );
  useEffect(() => {
    const closeMenusOutside = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return;
      document
        .querySelectorAll<HTMLDetailsElement>(
          ".titlebar-actions > details[open], .editor-toolbar > details[open]",
        )
        .forEach((menu) => {
          if (!menu.contains(event.target as Node)) menu.open = false;
        });
    };
    document.addEventListener("pointerdown", closeMenusOutside, true);
    return () =>
      document.removeEventListener("pointerdown", closeMenusOutside, true);
  }, []);
  const dirtyTabSignature = workspace.tabs
    .filter(({ session: tabSession }) => isDirty(tabSession))
    .map(({ id, session: tabSession }) => `${id}:${tabSession.currentRevision}`)
    .join("|");
  const hasDirtyTabs = dirtyTabSignature !== "";
  const applicationSessionTabSignature = JSON.stringify(
    workspace.tabs.map(({ id, session: value }) => [id, value.path]),
  );

  useLayoutEffect(() => {
    workspaceRef.current = workspace;
  }, [workspace]);

  useLayoutEffect(() => {
    busyRef.current = busy;
  }, [busy]);

  useEffect(() => {
    folderWorkspaceRef.current = folderWorkspace;
  }, [folderWorkspace]);

  useEffect(() => {
    if (!recoveryReady || !documentAdapter?.listRecentWorkspaces) return;
    let disposed = false;
    void documentAdapter.listRecentWorkspaces().then(
      (paths) => {
        if (!disposed)
          setRecentWorkspaces((current) =>
            [...new Set([...current, ...paths])].slice(0, 10),
          );
      },
      () => undefined,
    );
    return () => {
      disposed = true;
    };
  }, [documentAdapter, recoveryReady]);

  useEffect(() => {
    const pendingId = pendingTabFocusId.current;
    if (pendingId === null) return;
    const index = workspace.tabs.findIndex(({ id }) => id === pendingId);
    if (index < 0) return;
    pendingTabFocusId.current = null;
    window.requestAnimationFrame(() => {
      document.getElementById(`workspace-tab-${index}`)?.focus();
    });
  }, [workspace.tabs]);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    editorModeRef.current = editorMode;
  }, [editorMode]);

  useEffect(() => {
    if (documentAdapter === undefined || folderWorkspaceRoot === null) return;

    let disposed = false;
    let refreshing = false;
    let refreshAgain = false;
    let debounceTimer: number | null = null;
    let unsubscribe: (() => void) | null = null;
    const root = folderWorkspaceRoot;
    const adapter = documentAdapter;

    async function refreshFromDisk() {
      if (refreshing) {
        refreshAgain = true;
        return;
      }
      refreshing = true;
      do {
        refreshAgain = false;
        try {
          const refreshed = await adapter.refreshWorkspace(root);
          if (!disposed) {
            setFolderWorkspace((current) =>
              current?.root === root ? refreshed : current,
            );
          }
        } catch (error) {
          if (!disposed) {
            setNotice(`自动刷新工作区失败：${getErrorMessage(error)}`);
          }
        }
      } while (refreshAgain && !disposed);
      refreshing = false;
    }

    void adapter
      .subscribeWorkspaceChanges((event) => {
        if (disposed || event.root !== root) return;
        if (debounceTimer !== null) window.clearTimeout(debounceTimer);
        debounceTimer = window.setTimeout(() => {
          debounceTimer = null;
          void refreshFromDisk();
        }, 180);
      })
      .then((stop) => {
        if (disposed) {
          void stop();
        } else {
          unsubscribe = stop;
        }
      })
      .catch((error: unknown) => {
        if (!disposed) {
          setNotice(`监听工作区失败：${getErrorMessage(error)}`);
        }
      });

    return () => {
      disposed = true;
      if (debounceTimer !== null) window.clearTimeout(debounceTimer);
      if (unsubscribe !== null) void unsubscribe();
    };
  }, [documentAdapter, folderWorkspaceRoot]);

  useEffect(() => {
    if (documentAdapter === undefined) return;
    let disposed = false;
    let unsubscribe: (() => void) | null = null;
    const adapter = documentAdapter;

    void adapter
      .subscribeWorkspaceSearch((event: WorkspaceSearchEvent) => {
        if (disposed || event.requestId !== activeWorkspaceSearch.current) {
          return;
        }
        if (event.kind === "batch") {
          setWorkspaceSearchState((current) => ({
            ...current,
            matches: [...current.matches, ...event.matches],
          }));
          return;
        }
        activeWorkspaceSearch.current = null;
        if (event.kind === "complete") {
          setWorkspaceSearchState((current) => ({
            ...current,
            phase: "complete",
            truncated: event.truncated,
          }));
        } else if (event.kind === "cancelled") {
          setWorkspaceSearchState((current) => ({
            ...current,
            phase: "cancelled",
          }));
        } else {
          setWorkspaceSearchState((current) => ({
            ...current,
            phase: "error",
          }));
          setNotice(`全局搜索失败：${event.message}`);
        }
      })
      .then((dispose) => {
        if (disposed) {
          dispose();
        } else {
          unsubscribe = dispose;
          setWorkspaceSearchAvailable(true);
        }
      })
      .catch((error: unknown) => {
        if (!disposed) {
          setNotice(`无法监听全局搜索结果：${getErrorMessage(error)}`);
        }
      });

    return () => {
      disposed = true;
      setWorkspaceSearchAvailable(false);
      const requestId = activeWorkspaceSearch.current;
      if (requestId !== null) {
        activeWorkspaceSearch.current = null;
        void adapter.cancelWorkspaceSearch(requestId);
      }
      unsubscribe?.();
    };
  }, [documentAdapter]);

  useEffect(() => {
    const parent = editorHost.current;
    if (!parent || !recoveryReady) return;

    const tab = workspaceRef.current.tabs.find(
      ({ id }) => id === activeDocumentId,
    );
    if (tab === undefined) return;

    for (const workspaceEditor of editors.current.values()) {
      workspaceEditor.host.hidden = true;
    }

    let workspaceEditor = editors.current.get(activeDocumentId);
    if (workspaceEditor === undefined) {
      const documentHost = document.createElement("div");
      documentHost.className = "editor-document-host";
      parent.append(documentHost);
      const pendingText = pendingTexts.current.get(activeDocumentId) ?? "";
      const sourceEditor: SourceEditor = createSourceEditor({
        parent: documentHost,
        text: tab.session.readOnly
          ? pendingText
          : normalizeLineEndings(pendingText, "\n"),
        lineSeparator: tab.session.readOnly ? tab.session.lineEnding : "\n",
        readOnly: tab.session.readOnly,
        placeholder: tab.session.readOnly ? undefined : emptyDocumentHint,
        mode: editorModeRef.current,
        markdownProfile: writingMarkdownProfile(
          settingsRef.current.scriptDelimiters,
        ),
        fontSize: settingsRef.current.fontSize,
        lineWrapping: settingsRef.current.lineWrapping,
        showWhitespace: settingsRef.current.showWhitespace,
        codeLineNumbers: settingsRef.current.codeLineNumbers,
        defaultCodeLanguage: preferredCodeLanguage(settingsRef.current),
        applyCodeLanguageToTypedFences:
          settingsRef.current.applyCodeLanguageToTypedFences,
        autoIndentCodeOnShiftTab: settingsRef.current.autoIndentCodeOnShiftTab,
        codeIndentWidth: settingsRef.current.codeIndentWidth,
        focusMode: settingsRef.current.focusMode,
        typewriterMode: settingsRef.current.typewriterMode,
        markdownAutoPair: settingsRef.current.markdownAutoPair,
        emojiSuggestions: settingsRef.current.emojiSuggestions,
        copyMarkdownAsPlainText: settingsRef.current.copyMarkdownAsPlainText,
        spellcheckEnabled: settingsRef.current.spellcheckEnabled,
        spellcheckLanguage: settingsRef.current.spellcheckLanguage,
        customWords:
          settingsRef.current.customWords[
            settingsRef.current.spellcheckLanguage
          ],
        onAddCustomWord: handleAddCustomWord,
        onImageContextMenu: (target) =>
          setImageOperations({ documentId: activeDocumentId, target }),
        onEditLink: (target) =>
          editLinkRequestRef.current(activeDocumentId, sourceEditor, target),
        onSelectionContextMenu: (request) => {
          if (
            busyRef.current ||
            editor.current !== sourceEditor ||
            workspaceRef.current.activeId !== activeDocumentId ||
            document.querySelector("dialog[open]")
          )
            return false;
          const menu = {
            ...request,
            documentId: activeDocumentId,
            owner: sourceEditor,
          };
          selectionMenuRef.current = menu;
          setSelectionMenu(menu);
          return true;
        },
        onTableResize: () =>
          tableResizeRequestRef.current(activeDocumentId, sourceEditor),
        onCodeFenceInfo: (range) =>
          codeLanguageRequestRef.current(activeDocumentId, sourceEditor, range),
        onUseCodeLanguage: (language) =>
          rememberCodeLanguageRef.current(language),
        isWorkspaceLinkAddress: (address) =>
          isWorkspaceLinkAddress(activeDocumentId, address),
        complexRenderers,
        trackSavePoints: true,
        initiallyDirty: isDirty(tab.session),
        onDocumentChange: (change) => {
          if (
            change.length !== 0 &&
            standbyDocumentIdRef.current === activeDocumentId
          ) {
            updateStandbyDocumentId(null);
          }
          dispatchWorkspace({
            type: "edit",
            id: activeDocumentId,
            change,
          });
        },
        onLinkActivate: (target) => {
          void activateMarkdownLinkRef.current(activeDocumentId, target);
        },
        resolveImageSource: (target) =>
          resolveWorkspaceImageRef.current(activeDocumentId, target),
        onImageFiles: (files) => {
          void importWorkspaceImageFilesRef.current(activeDocumentId, files);
        },
        onSearchRequest: () => openDocumentSearch("find", true),
      });
      workspaceEditor = { editor: sourceEditor, host: documentHost };
      editors.current.set(activeDocumentId, workspaceEditor);
      pendingTexts.current.delete(activeDocumentId);
    } else {
      if (editor.current !== workspaceEditor.editor)
        workspaceEditor.editor.separateUndoGroup();
      workspaceEditor.editor.setMarkdownProfile(
        writingMarkdownProfile(settingsRef.current.scriptDelimiters),
      );
      workspaceEditor.editor.setMode(editorModeRef.current);
      workspaceEditor.editor.setPreferences({
        fontSize: settingsRef.current.fontSize,
        lineWrapping: settingsRef.current.lineWrapping,
        showWhitespace: settingsRef.current.showWhitespace,
        codeLineNumbers: settingsRef.current.codeLineNumbers,
        defaultCodeLanguage: preferredCodeLanguage(settingsRef.current),
        applyCodeLanguageToTypedFences:
          settingsRef.current.applyCodeLanguageToTypedFences,
        autoIndentCodeOnShiftTab: settingsRef.current.autoIndentCodeOnShiftTab,
        codeIndentWidth: settingsRef.current.codeIndentWidth,
        focusMode: settingsRef.current.focusMode,
        typewriterMode: settingsRef.current.typewriterMode,
        markdownAutoPair: settingsRef.current.markdownAutoPair,
        emojiSuggestions: settingsRef.current.emojiSuggestions,
        copyMarkdownAsPlainText: settingsRef.current.copyMarkdownAsPlainText,
        spellcheckEnabled: settingsRef.current.spellcheckEnabled,
        spellcheckLanguage: settingsRef.current.spellcheckLanguage,
        customWords:
          settingsRef.current.customWords[
            settingsRef.current.spellcheckLanguage
          ],
        onAddCustomWord: handleAddCustomWord,
      });
    }
    workspaceEditor.host.hidden = false;
    editor.current = workspaceEditor.editor;
    workspaceEditor.editor.setWritingWidth(
      resolveWritingWidth(settingsRef.current.writingWidth).width,
    );
    workspaceEditor.editor.setWritingSpacing(
      writingLineHeights[settingsRef.current.writingLineSpacing],
      writingParagraphGaps[settingsRef.current.writingParagraphSpacing].editor,
    );
    const restoring = pendingLinkRestore.current;
    if (restoring !== null) {
      pendingLinkRestore.current = null;
      const { location, direction } = restoring;
      if (
        location.documentId === activeDocumentId &&
        location.owner === workspaceEditor.editor
      ) {
        restoreLinkLocationRef.current(location, direction);
        return;
      }
    }
    const linkJump = pendingLinkJump.current;
    const finishLink = (source?: SourceScrollAnchor) => {
      if (linkJump !== null && linkJump === pendingLinkJump.current)
        void finishLinkJumpRef.current(source);
    };
    if (
      linkJump?.documentId === activeDocumentId &&
      linkJump.fragment !== null
    ) {
      pendingReveal.current = null;
      pendingPositions.current.delete(activeDocumentId);
      finishLink();
      return;
    }
    const reveal = pendingReveal.current;
    if (reveal?.documentId === activeDocumentId) {
      pendingReveal.current = null;
      workspaceEditor.editor.revealPosition(reveal.position);
    } else {
      workspaceEditor.editor.focus();
    }
    const position = pendingPositions.current.get(activeDocumentId);
    if (position !== undefined)
      pendingPositions.current.delete(activeDocumentId);
    if (position !== undefined && reveal?.documentId !== activeDocumentId) {
      const restoredEditor = workspaceEditor.editor;
      restoredEditor.restoreSelection(position);
      const anchor = {
        line: position.scrollLine,
        fraction: position.scrollFraction,
      };
      finishLink(anchor);
      window.requestAnimationFrame(() =>
        window.requestAnimationFrame(() => {
          if (editors.current.get(activeDocumentId)?.editor === restoredEditor)
            restoredEditor.scrollToAnchor(anchor);
        }),
      );
    } else finishLink();
  }, [
    activeDocumentId,
    recoveryReady,
    editorGeneration,
    handleAddCustomWord,
    isWorkspaceLinkAddress,
    openDocumentSearch,
  ]);

  useEffect(() => {
    editor.current?.setMode(editorMode);
  }, [activeDocumentId, editorMode, recoveryReady]);

  useEffect(() => {
    if (!searchOpen) return;
    const frame = window.requestAnimationFrame(() => {
      const input =
        searchFocusRequest?.field === "replace"
          ? replacementInput.current
          : searchInput.current;
      input?.focus();
      input?.select();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [searchOpen, searchFocusRequest]);

  useEffect(() => {
    if (!searchOpen) return;
    editor.current?.runSearch(
      searchQuery,
      replacement,
      searchOptions,
      "update",
    );
  }, [
    activeDocumentId,
    editorGeneration,
    replacement,
    searchOpen,
    searchOptions,
    searchQuery,
  ]);

  useEffect(() => {
    const sourceEditor = editor.current;
    if (!searchOpen || !sourceEditor) return;
    sourceEditor.setSearchStatusListener((status, scoped) =>
      setSearchStatus({ documentId: activeDocumentId, status, scoped }),
    );
    return () => sourceEditor.setSearchStatusListener(null);
  }, [activeDocumentId, editorGeneration, searchOpen]);

  useEffect(() => {
    editor.current?.setMarkdownProfile(
      writingMarkdownProfile(settings.scriptDelimiters),
    );
  }, [settings.scriptDelimiters]);

  useEffect(() => {
    editor.current?.setPreferences({
      fontSize: settings.fontSize,
      lineWrapping: settings.lineWrapping,
      showWhitespace: settings.showWhitespace,
      codeLineNumbers: settings.codeLineNumbers,
      defaultCodeLanguage: resolvedCodeLanguage,
      applyCodeLanguageToTypedFences: settings.applyCodeLanguageToTypedFences,
      autoIndentCodeOnShiftTab: settings.autoIndentCodeOnShiftTab,
      codeIndentWidth: settings.codeIndentWidth,
      focusMode: settings.focusMode,
      typewriterMode: settings.typewriterMode,
      markdownAutoPair: settings.markdownAutoPair,
      emojiSuggestions: settings.emojiSuggestions,
      copyMarkdownAsPlainText: settings.copyMarkdownAsPlainText,
      spellcheckEnabled: settings.spellcheckEnabled,
      spellcheckLanguage: settings.spellcheckLanguage,
      customWords: settings.customWords[settings.spellcheckLanguage],
      onAddCustomWord: handleAddCustomWord,
    });
  }, [
    activeDocumentId,
    recoveryReady,
    settings.fontSize,
    settings.focusMode,
    settings.lineWrapping,
    settings.showWhitespace,
    settings.codeLineNumbers,
    resolvedCodeLanguage,
    settings.applyCodeLanguageToTypedFences,
    settings.autoIndentCodeOnShiftTab,
    settings.codeIndentWidth,
    settings.markdownAutoPair,
    settings.emojiSuggestions,
    settings.copyMarkdownAsPlainText,
    settings.spellcheckEnabled,
    settings.spellcheckLanguage,
    settings.customWords,
    settings.typewriterMode,
    handleAddCustomWord,
  ]);

  useEffect(() => {
    const sourceEditor = editor.current;
    setOutlineState(null);
    setSectionPlacement((current) =>
      outlineVisible &&
      current?.documentId === activeDocumentId &&
      current.editor === sourceEditor
        ? current
        : null,
    );
    if (!sourceEditor || !outlineVisible) {
      sourceEditor?.setOutlineListener(null);
      return;
    }

    let active = true;
    sourceEditor.setOutlineListener((items, current, collapsed) => {
      const tab = getActiveWorkspaceTab(workspaceRef.current);
      if (!active || tab.id !== activeDocumentId) return;
      setOutlineState({
        documentId: tab.id,
        items,
        current,
        collapsed,
      });
    });

    return () => {
      active = false;
      sourceEditor.setOutlineListener(null);
    };
  }, [activeDocumentId, outlineVisible, recoveryReady, editorGeneration]);

  useEffect(() => {
    const sourceEditor = editor.current;
    if (!sourceEditor) return;

    let active = true;
    sourceEditor.setStatisticsListener((nextStatistics) => {
      if (active) {
        setStatisticsState({
          documentId: activeDocumentId,
          statistics: nextStatistics,
        });
      }
    });
    return () => {
      active = false;
      sourceEditor.setStatisticsListener(null);
    };
  }, [activeDocumentId, recoveryReady, editorGeneration]);

  useEffect(() => {
    const sourceEditor = editor.current;
    if (!sourceEditor) return;
    sourceEditor.setFormattingListener(
      (context, hasLinkDestination, hasRemovableLink) =>
        setFormattingState({
          documentId: activeDocumentId,
          context,
          hasLinkDestination,
          hasRemovableLink,
        }),
    );
    return () => sourceEditor.setFormattingListener(null);
  }, [activeDocumentId, recoveryReady, editorGeneration]);

  useEffect(() => {
    const sourceEditor = editor.current;
    if (!sourceEditor) return;
    sourceEditor.setHistoryListener((history) =>
      setHistoryState({ documentId: activeDocumentId, history }),
    );
    return () => sourceEditor.setHistoryListener(null);
  }, [activeDocumentId, recoveryReady, editorGeneration]);

  const updateSettings = useCallback((next: AppSettings) => {
    settingsRef.current = next;
    saveAppSettings(next);
    setSettings(next);
  }, []);

  function setToolbarPosition(position: AppSettings["toolbarPosition"]) {
    const current = settingsRef.current;
    if (position !== current.toolbarPosition)
      updateSettings({ ...current, toolbarPosition: position });
  }

  function toggleToolbarPosition() {
    setToolbarPosition(
      settingsRef.current.toolbarPosition === "top" ? "bottom" : "top",
    );
  }

  function chooseWritingWidth(writingWidth: WritingWidth) {
    const current = settingsRef.current;
    if (current.writingWidth === writingWidth) return;
    editor.current?.setWritingWidth(resolveWritingWidth(writingWidth).width);
    updateSettings({ ...current, writingWidth });
  }

  function chooseWritingSpacing(
    field: WritingSpacingField,
    spacing: WritingSpacing,
  ) {
    const current = settingsRef.current;
    if (current[field] === spacing) return;
    const next = { ...current, [field]: spacing };
    editor.current?.setWritingSpacing(
      writingLineHeights[next.writingLineSpacing],
      writingParagraphGaps[next.writingParagraphSpacing].editor,
    );
    updateSettings(next);
  }

  function chooseOutlineDisplay(outlineDisplay: AppSettings["outlineDisplay"]) {
    const current = settingsRef.current;
    if (current.outlineDisplay !== outlineDisplay)
      updateSettings({ ...current, outlineDisplay });
  }

  const adjustWritingFontSize = useCallback(
    (action: WritingFontAction) => {
      if (editor.current?.isComposing()) return;
      const current = settingsRef.current;
      const fontSize = nextWritingFontSize(current.fontSize, action);
      if (fontSize !== current.fontSize)
        updateSettings({ ...current, fontSize });
    },
    [updateSettings],
  );

  rememberCodeLanguageRef.current = (info) => {
    const language = reusableCodeLanguage(info);
    const current = settingsRef.current;
    if (language && language !== current.lastCodeLanguage)
      updateSettings({ ...current, lastCodeLanguage: language });
  };

  function addCustomWord(value: string): boolean {
    const current = settingsRef.current;
    const word = normalizeCustomWord(value);
    if (word === null) {
      setNotice("请输入不超过 64 个字符的英文词语，可包含英文撇号。");
      return false;
    }
    const words = current.customWords[current.spellcheckLanguage];
    if (words.includes(word)) {
      setNotice(`“${word}”已在个人词典中。`);
      return true;
    }
    if (words.length >= MAX_CUSTOM_WORDS) {
      setNotice(
        `个人词典最多保存 ${MAX_CUSTOM_WORDS} 个词语，请先移除不再使用的词语。`,
      );
      return false;
    }
    updateSettings({
      ...current,
      customWords: {
        ...current.customWords,
        [current.spellcheckLanguage]: parseCustomWords([...words, word]),
      },
    });
    setNotice(
      `已将“${word}”加入${current.spellcheckLanguage === "en-US" ? "美式" : "英式"}英语个人词典。`,
    );
    return true;
  }

  function removeCustomWord(word: string) {
    const current = settingsRef.current;
    updateSettings({
      ...current,
      customWords: {
        ...current.customWords,
        [current.spellcheckLanguage]: current.customWords[
          current.spellcheckLanguage
        ].filter((candidate) => candidate !== word),
      },
    });
    setNotice(`已移除个人词语“${word}”。`);
  }

  function updateShortcut(action: ShortcutAction, shortcut: string) {
    if (hasShortcutConflict(settings.shortcuts, action, shortcut)) {
      setNotice(`快捷键 ${formatShortcut(shortcut)} 已被其他操作使用。`);
      return;
    }
    setNotice(null);
    updateSettings({
      ...settings,
      shortcuts: { ...settings.shortcuts, [action]: shortcut },
    });
  }

  async function installThemeFile(file: File | undefined): Promise<void> {
    if (file === undefined) return;
    try {
      const installed = installDocumentTheme(
        documentStyleLibrary,
        file.name,
        await file.text(),
      );
      saveDocumentStyleLibrary(installed.library);
      setDocumentStyleLibrary(installed.library);
      updateSettings({
        ...settings,
        documentThemeId: installed.theme.id,
      });
      setNotice(`已安装并启用文档主题“${installed.theme.name}”。`);
    } catch (error) {
      setNotice(`安装文档主题失败：${getErrorMessage(error)}`);
    } finally {
      if (documentThemeInput.current !== null) {
        documentThemeInput.current.value = "";
      }
    }
  }

  function deleteActiveDocumentTheme(): void {
    if (activeDocumentTheme === null) return;
    const next = removeDocumentTheme(
      documentStyleLibrary,
      activeDocumentTheme.id,
    );
    try {
      saveDocumentStyleLibrary(next);
      setDocumentStyleLibrary(next);
      updateSettings({ ...settings, documentThemeId: null });
      setNotice(`已移除文档主题“${activeDocumentTheme.name}”。`);
    } catch (error) {
      setNotice(`移除文档主题失败：${getErrorMessage(error)}`);
    }
  }

  async function installTrustedCssFile(file: File | undefined): Promise<void> {
    if (file === undefined) return;
    if (!trustedCssAcknowledged) {
      setNotice("请先确认理解受信 CSS 会改变文档布局。");
      return;
    }
    try {
      const next = installTrustedDocumentCss(
        documentStyleLibrary,
        file.name,
        await file.text(),
      );
      saveDocumentStyleLibrary(next);
      setDocumentStyleLibrary(next);
      updateSettings({ ...settings, trustedDocumentCssEnabled: true });
      setTrustedCssAcknowledged(false);
      setNotice(
        `已加载并启用受信 CSS“${next.trustedCss?.name ?? file.name}”。`,
      );
    } catch (error) {
      setNotice(`加载受信 CSS 失败：${getErrorMessage(error)}`);
    } finally {
      if (trustedDocumentCssInput.current !== null) {
        trustedDocumentCssInput.current.value = "";
      }
    }
  }

  function removeTrustedDocumentCss(): void {
    if (documentStyleLibrary.trustedCss === null) return;
    const next = { ...documentStyleLibrary, trustedCss: null };
    try {
      saveDocumentStyleLibrary(next);
      setDocumentStyleLibrary(next);
      updateSettings({ ...settings, trustedDocumentCssEnabled: false });
      setTrustedCssAcknowledged(false);
      setNotice("已移除受信文档 CSS。");
    } catch (error) {
      setNotice(`移除受信 CSS 失败：${getErrorMessage(error)}`);
    }
  }

  useEffect(() => {
    if (!documentAdapter || recoveryCheckStarted.current) return;
    recoveryCheckStarted.current = true;

    void (async () => {
      const resumed: DecodedDocument[] = [];
      try {
        try {
          if (settingsRef.current.restoreSessionEnabled) {
            const previous = await documentAdapter.restoreApplicationSession();
            setEditorMode(previous.editorMode);
            setViewLayout(previous.viewLayout);
            setFolderWorkspace(previous.workspace);
            for (const item of previous.documents) {
              const decoded = decodeDocument(item.document.bytes, {
                id: globalThis.crypto.randomUUID(),
                path: item.document.path,
                diskFingerprint: item.document.diskFingerprint,
              });
              resumed.push(decoded);
              pendingTexts.current.set(decoded.session.id, decoded.text);
              pendingPositions.current.set(decoded.session.id, item.position);
              if (
                item.position.previewLine != null &&
                item.position.previewFraction != null
              )
                previewPositions.set(decoded.session.id, {
                  line: item.position.previewLine,
                  fraction: item.position.previewFraction,
                });
            }
            if (resumed.length > 0) {
              dispatchWorkspace({
                type: "replaceAll",
                sessions: resumed.map((document) => document.session),
                activeId:
                  resumed.find(
                    ({ session }) => session.path === previous.activePath,
                  )?.session.id ?? resumed[0]!.session.id,
              });
              updateStandbyDocumentId(null);
              pendingTexts.current.delete(initialDocument.session.id);
            }
            if (previous.warnings.length > 0)
              setNotice(
                `已恢复可用的会话内容；${previous.warnings.slice(0, 3).join("；")}`,
              );
          }
          setApplicationSessionWritable(true);
        } catch (error) {
          setNotice(
            `恢复上次会话失败：${getErrorMessage(error)}。当前仍可打开和编辑文件。`,
          );
        }
        const snapshot = await documentAdapter.loadRecoverySnapshot();
        if (snapshot === null) {
          recoveryWritable.current = true;
          setRecoveryStatus("ready");
          return;
        }

        const sourceNames = snapshot.documents.map(({ session: tabSession }) =>
          getDocumentName(tabSession.path),
        );
        const recoveryDescription =
          sourceNames.length === 1
            ? `“${sourceNames[0]}”`
            : `${sourceNames.length} 个文档`;
        const shouldRestore = await confirmAction(
          `发现 ${snapshot.capturedAt} 自动保存的${recoveryDescription}恢复工作区。是否恢复？`,
        );
        if (!shouldRestore) {
          await documentAdapter.clearRecoverySnapshot();
          recoveryWritable.current = true;
          setRecoveryStatus("ready");
          return;
        }

        // Recovery content deliberately reopens as an untitled draft. Native
        // path authorization is granted only by an explicit file dialog, so a
        // recovered webview cannot silently regain access to an old path.
        const recoveredIds = new Map<string, string>();
        const recovered = snapshot.documents.map((document) => {
          const id = globalThis.crypto.randomUUID();
          recoveredIds.set(document.session.id, id);
          return {
            text: document.text,
            session: {
              ...document.session,
              id,
              path: null,
              diskFingerprint: null,
            },
          } satisfies DecodedDocument;
        });
        for (const workspaceEditor of editors.current.values()) {
          workspaceEditor.editor.destroy();
          workspaceEditor.host.remove();
        }
        editors.current.clear();
        pendingTexts.current.clear();
        for (const document of [...resumed, ...recovered]) {
          pendingTexts.current.set(document.session.id, document.text);
        }
        const restoredActiveId =
          recoveredIds.get(snapshot.activeId) ?? recovered[0]?.session.id;
        if (restoredActiveId === undefined) {
          throw new Error("恢复工作区不包含可打开的文档");
        }
        dispatchWorkspace({
          type: "replaceAll",
          sessions: [...resumed, ...recovered].map(
            ({ session: recoveredSession }) => recoveredSession,
          ),
          activeId: restoredActiveId,
        });
        updateStandbyDocumentId(null);
        setNotice(
          `已恢复${recoveryDescription}的未保存内容。为保护原文件，所有标签均需使用“另存为”确认保存位置。`,
        );
        recoveryWritable.current = true;
        setRecoveryStatus("ready");
      } catch (error) {
        setRecoveryStatus("unavailable");
        setNotice(`读取恢复稿失败：${getErrorMessage(error)}`);
      }
    })();
  }, [confirmAction, documentAdapter, previewPositions]);

  useEffect(() => {
    if (
      !documentAdapter ||
      recoveryStatus !== "ready" ||
      (!applicationSessionWritable && settings.restoreSessionEnabled)
    )
      return;
    const saveLatest = () => {
      const current = workspaceRef.current;
      let snapshot: ApplicationSession | null = null;
      if (settingsRef.current.restoreSessionEnabled) {
        const seen = new Set<string>();
        const documents = current.tabs.flatMap(
          ({ id, session: tabSession }) => {
            if (
              tabSession.path === null ||
              tabSession.diskFingerprint === null ||
              seen.has(tabSession.path)
            )
              return [];
            seen.add(tabSession.path);
            const sourceEditor = editors.current.get(id)?.editor;
            const selection = sourceEditor?.getSelection();
            const scroll = sourceEditor?.getScrollAnchor();
            const position =
              sourceEditor && selection && scroll
                ? {
                    ...selection,
                    scrollLine: scroll.line,
                    scrollFraction: scroll.fraction,
                  }
                : (pendingPositions.current.get(id) ?? {
                    anchor: 0,
                    head: 0,
                    scrollLine: 1,
                    scrollFraction: 0,
                  });
            const preview = previewPositions.get(id);
            return [
              {
                path: tabSession.path,
                position: {
                  ...position,
                  ...(preview
                    ? {
                        previewLine: preview.line,
                        previewFraction: preview.fraction,
                      }
                    : {}),
                },
              },
            ];
          },
        );
        snapshot = {
          version: 1,
          workspaceRoot: folderWorkspaceRef.current?.root ?? null,
          activePath:
            current.tabs.find(({ id }) => id === current.activeId)?.session
              .path ?? null,
          editorMode: editorModeRef.current,
          viewLayout: viewLayoutRef.current,
          documents,
        };
        if (!documents.some(({ path }) => path === snapshot?.activePath))
          snapshot = { ...snapshot, activePath: null };
      }
      const signature = JSON.stringify(snapshot);
      if (signature === lastApplicationSessionSignature.current) return;
      lastApplicationSessionSignature.current = signature;
      applicationSessionOperations.current =
        applicationSessionOperations.current
          .catch(() => undefined)
          .then(() => documentAdapter.saveApplicationSession(snapshot))
          .then(() => {
            // Explicitly clearing an invalid record permits fresh sessions.
            if (snapshot === null) setApplicationSessionWritable(true);
          });
      void applicationSessionOperations.current.catch((error: unknown) => {
        if (lastApplicationSessionSignature.current === signature)
          lastApplicationSessionSignature.current = null;
        setNotice(`记录上次会话失败：${getErrorMessage(error)}`);
      });
    };
    const initialSave = window.setTimeout(saveLatest, 200);
    const timer = window.setInterval(saveLatest, 1000);
    window.addEventListener("pagehide", saveLatest);
    window.addEventListener("blur", saveLatest);
    return () => {
      window.clearTimeout(initialSave);
      window.clearInterval(timer);
      window.removeEventListener("pagehide", saveLatest);
      window.removeEventListener("blur", saveLatest);
    };
  }, [
    documentAdapter,
    recoveryStatus,
    previewPositions,
    applicationSessionTabSignature,
    applicationSessionWritable,
    activeDocumentId,
    folderWorkspaceRoot,
    settings.restoreSessionEnabled,
    editorMode,
    viewLayout,
  ]);

  useEffect(() => {
    if (!documentAdapter) return;

    void documentAdapter
      .listRecentDocuments()
      .then(setRecentDocuments)
      .catch((error: unknown) => {
        setNotice(`读取最近文件失败：${getErrorMessage(error)}`);
      });
  }, [documentAdapter]);

  useEffect(() => {
    if (
      !documentAdapter ||
      recoveryStatus !== "ready" ||
      !recoveryWritable.current
    )
      return;

    if (!hasDirtyTabs) {
      const operation = recoveryOperations.current
        .catch(() => undefined)
        .then(() => documentAdapter.clearRecoverySnapshot())
        .then(() => {
          lastRecoverySignature.current = null;
        });
      recoveryOperations.current = operation;
      void operation.catch((error: unknown) => {
        setNotice(`清理恢复稿失败：${getErrorMessage(error)}`);
      });
      return;
    }

    const saveLatestSnapshot = () => {
      // Do not retain a full snapshot per timer tick behind a slow native write.
      if (recoveryWritePending.current) return;
      recoveryWritePending.current = true;
      let signature: string | null = null;
      const operation = recoveryOperations.current
        .catch(() => undefined)
        .then(async () => {
          // Earlier writes/clears may have awaited I/O. Read canonical state now.
          const currentWorkspace = workspaceRef.current;
          const dirtyTabs = currentWorkspace.tabs.filter(
            ({ session: tabSession }) => isDirty(tabSession),
          );
          if (dirtyTabs.length === 0) return;
          signature = JSON.stringify(
            dirtyTabs.map(({ id, session: tabSession }) => [
              id,
              tabSession.currentRevision,
              tabSession.path,
            ]),
          );
          if (signature === lastRecoverySignature.current) return;
          const documents = dirtyTabs.map(({ id, session: tabSession }) => ({
            text:
              editors.current.get(id)?.editor.getText() ??
              pendingTexts.current.get(id),
            session: tabSession,
          }));
          if (documents.some(({ text }) => text === undefined)) return;
          const recoveryActiveId = dirtyTabs.some(
            ({ id }) => id === currentWorkspace.activeId,
          )
            ? currentWorkspace.activeId
            : dirtyTabs[0]!.id;
          const snapshot = createWorkspaceRecoverySnapshot(
            documents.map(({ text, session: tabSession }) => ({
              text: text ?? "",
              session: tabSession,
            })),
            recoveryActiveId,
          );
          lastRecoverySignature.current = signature;
          await documentAdapter.saveRecoverySnapshot(snapshot);
        })
        .finally(() => {
          recoveryWritePending.current = false;
        });
      recoveryOperations.current = operation;
      void operation.catch((error: unknown) => {
        if (lastRecoverySignature.current === signature) {
          lastRecoverySignature.current = null;
        }
        setNotice(`创建恢复稿失败：${getErrorMessage(error)}`);
      });
    };

    const interval = window.setInterval(saveLatestSnapshot, 1000);

    return () => window.clearInterval(interval);
  }, [hasDirtyTabs, documentAdapter, recoveryStatus]);

  useEffect(() => {
    if (!settings.autoSaveEnabled) {
      autoSavePausedDocuments.current.clear();
      return;
    }
    if (
      !documentAdapter ||
      recoveryStatus !== "ready" ||
      busy ||
      dirtyTabSignature === ""
    ) {
      return;
    }
    const adapter = documentAdapter;
    const timer = window.setTimeout(() => {
      if (autoSaveInFlight.current) return;
      const candidates = workspaceRef.current.tabs.filter(
        ({ id, session: tabSession }) =>
          isDirty(tabSession) &&
          !tabSession.readOnly &&
          tabSession.path !== null &&
          tabSession.diskFingerprint !== null &&
          !autoSavePausedDocuments.current.has(id),
      );
      if (candidates.length === 0) return;
      autoSaveInFlight.current = true;
      void (async () => {
        let savedAny = false;
        for (const candidate of candidates) {
          const current = workspaceRef.current.tabs.find(
            ({ id }) => id === candidate.id,
          );
          if (
            current === undefined ||
            !isDirty(current.session) ||
            current.session.readOnly ||
            current.session.path === null ||
            current.session.diskFingerprint === null ||
            autoSavePausedDocuments.current.has(current.id)
          ) {
            continue;
          }
          const sourceEditor = editors.current.get(current.id)?.editor;
          const savePoint = sourceEditor?.captureSavePoint();
          const text =
            sourceEditor?.getText() ?? pendingTexts.current.get(current.id);
          if (text === undefined) continue;
          const revision = current.session.currentRevision;
          try {
            const saved = await adapter.saveDocument({
              path: current.session.path,
              bytes: encodeDocument(
                normalizeLineEndings(text, current.session.lineEnding),
                current.session,
              ),
              expectedFingerprint: current.session.diskFingerprint,
            });
            dispatchWorkspace({
              type: "save",
              id: current.id,
              path: saved.path,
              diskFingerprint: saved.diskFingerprint,
              revision,
              ...(editors.current.get(current.id) === undefined
                ? {}
                : {
                    atSavePoint: editors.current
                      .get(current.id)!
                      .editor.recordSavePoint(
                        savePoint ?? createSourceSavePoint(text),
                      ),
                  }),
            });
            autoSavePausedDocuments.current.delete(current.id);
            savedAny = true;
          } catch (error) {
            autoSavePausedDocuments.current.add(current.id);
            if (
              error instanceof DocumentConflictError &&
              current.session.path !== null
            )
              setDocumentConflicts((conflicts) => ({
                ...conflicts,
                [current.id]: {
                  path: current.session.path!,
                  message: error.message,
                },
              }));
            setNotice(
              `“${getDocumentName(current.session.path)}”自动保存失败，已暂停该标签的自动保存：${getErrorMessage(error)}。请手动保存或另存为解决。`,
            );
          }
        }
        if (savedAny) {
          void adapter
            .listRecentDocuments()
            .then(setRecentDocuments)
            .catch((error: unknown) => {
              setNotice(`刷新最近文件失败：${getErrorMessage(error)}`);
            });
        }
      })().finally(() => {
        autoSaveInFlight.current = false;
      });
    }, settings.autoSaveDelaySeconds * 1000);
    return () => window.clearTimeout(timer);
  }, [
    busy,
    dirtyTabSignature,
    documentAdapter,
    recoveryStatus,
    settings.autoSaveDelaySeconds,
    settings.autoSaveEnabled,
  ]);

  function acceptOpenedDocument(opened: OpenedDocumentFile): DecodedDocument {
    const openTab = findWorkspaceTabByPath(workspaceRef.current, opened.path);
    const decoded = decodeDocument(opened.bytes, {
      id: openTab?.id ?? globalThis.crypto.randomUUID(),
      path: opened.path,
      diskFingerprint: opened.diskFingerprint,
    });
    autoSavePausedDocuments.current.delete(decoded.session.id);
    if (openTab !== undefined) {
      dispatchWorkspace({ type: "activate", id: openTab.id });
      setNotice("该文件已在标签页中打开");
    } else {
      pendingTexts.current.set(decoded.session.id, decoded.text);
      const standbyId = standbyDocumentIdRef.current;
      if (standbyId !== null) {
        updateStandbyDocumentId(null);
        const standbyEditor = editors.current.get(standbyId);
        standbyEditor?.editor.destroy();
        standbyEditor?.host.remove();
        editors.current.delete(standbyId);
        if (editor.current === standbyEditor?.editor) editor.current = null;
        pendingTexts.current.delete(standbyId);
        dispatchWorkspace({ type: "replace", session: decoded.session });
      } else {
        dispatchWorkspace({ type: "add", session: decoded.session });
      }
    }
    if (decoded.session.readOnly) {
      setNotice(
        "文件包含当前版本不能安全回写的编码或换行符，已用只读模式打开。",
      );
    }
    return decoded;
  }

  useEffect(() => {
    acceptExternalDocumentRef.current = (event) => {
      if (event.kind === "error") {
        setNotice(`无法打开“${getDocumentName(event.path)}”：${event.message}`);
        return;
      }
      acceptOpenedDocument(event.document);
      refreshRecentDocuments();
      setNotice(`已打开：${event.document.path}`);
    };
  });

  useEffect(() => {
    if (!documentAdapter || !recoveryReady) return;
    let disposed = false;
    let unsubscribe: (() => void) | null = null;
    void documentAdapter
      .subscribeExternalDocuments((event) =>
        acceptExternalDocumentRef.current(event),
      )
      .then((stop) => {
        if (disposed) stop();
        else unsubscribe = stop;
      })
      .catch((error: unknown) => {
        setNotice(`无法监听拖入文件：${getErrorMessage(error)}`);
      });
    if (!startupOpenStarted.current) {
      startupOpenStarted.current = true;
      void documentAdapter
        .openStartupDocuments()
        .then((events) => {
          for (const event of events) acceptExternalDocumentRef.current(event);
        })
        .catch((error: unknown) => {
          setNotice(`无法打开启动参数文件：${getErrorMessage(error)}`);
        });
    }
    return () => {
      disposed = true;
      unsubscribe?.();
    };
  }, [documentAdapter, recoveryReady]);

  useEffect(() => {
    if (!documentAdapter || !recoveryReady) return;
    let disposed = false;
    let unsubscribe: (() => void) | null = null;
    void documentAdapter
      .subscribeDroppedImages((path) => {
        if (disposed) return;
        nativeImageDropQueue.current = nativeImageDropQueue.current
          .catch(() => undefined)
          .then(() => importNativeDroppedImageRef.current(path));
      })
      .then((stop) => {
        if (disposed) stop();
        else unsubscribe = stop;
      })
      .catch((error: unknown) => {
        if (!disposed) setNotice(`无法监听拖入图片：${getErrorMessage(error)}`);
      });
    return () => {
      disposed = true;
      unsubscribe?.();
    };
  }, [documentAdapter, recoveryReady]);

  function refreshRecentDocuments() {
    if (!documentAdapter) return;
    void documentAdapter
      .listRecentDocuments()
      .then(setRecentDocuments)
      .catch((error: unknown) => {
        setNotice(`刷新最近文件失败：${getErrorMessage(error)}`);
      });
  }

  async function openDocument(
    recentPath?: string,
    reopenClosed?: boolean,
  ): Promise<boolean> {
    if (!documentAdapter || busyRef.current) return false;
    const alreadyOpen =
      recentPath === undefined
        ? undefined
        : findWorkspaceTabByPath(workspaceRef.current, recentPath);
    if (alreadyOpen !== undefined) {
      dispatchWorkspace({ type: "activate", id: alreadyOpen.id });
      setNotice("该文件已在标签页中打开");
      return true;
    }

    busyRef.current = true;
    setBusy(true);
    setNotice(null);
    try {
      if (recentPath !== undefined) {
        // A closed tab can be reopened before its native release completes.
        // Read only after that release, so it cannot revoke the new grant.
        await closingFileReleases.current.get(recentPath);
        const openTab = findWorkspaceTabByPath(
          workspaceRef.current,
          recentPath,
        );
        if (openTab !== undefined) {
          dispatchWorkspace({ type: "activate", id: openTab.id });
          setNotice("该文件已在标签页中打开");
          return true;
        }
      }
      const opened =
        recentPath === undefined
          ? await documentAdapter.openDocument()
          : await documentAdapter.openRecentDocument(recentPath, reopenClosed);
      if (opened === null) return false;
      acceptOpenedDocument(opened);
      refreshRecentDocuments();
      return true;
    } catch (error) {
      setNotice(`打开失败：${getErrorMessage(error)}`);
      return false;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  function closeDiscoveryMenus() {
    document
      .querySelectorAll<HTMLDetailsElement>(
        ".titlebar-actions > details[open], .editor-toolbar details[open]",
      )
      .forEach((menu) => {
        menu.open = false;
      });
  }

  function showQuickOpen() {
    if (!recoveryReady || busyRef.current || editor.current?.isComposing())
      return;
    quickOpenReturnFocus.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    closeDiscoveryMenus();
    setQuickOpenVisible(true);
  }

  function showLineJump() {
    const source = editor.current;
    if (!source || !recoveryReady || busyRef.current || source.isComposing())
      return;
    closeDiscoveryMenus();
    setLineJump({
      documentId: activeDocumentId,
      initial: source.getLineColumn(),
    });
  }

  function resolveLineJump(location: SourceLineColumn): number | string {
    const source = editor.current;
    if (
      !source ||
      lineJump?.documentId !== getActiveWorkspaceTab(workspaceRef.current).id
    )
      return "文档已切换，请重新打开跳转。";
    if (busyRef.current) return "文档暂不可用，请稍后重试。";
    const result = source.resolveLineColumn(location);
    switch (result.kind) {
      case "position":
        return result.position;
      case "line":
        return `行号应在 1–${result.maximum} 之间。`;
      case "column":
        return `第 ${location.line} 行的列号应在 1–${result.maximum} 之间。`;
      case "insideCharacter":
        return "该列位于字符内部，请使用相邻列号。";
    }
  }

  function applyLineJump(position: number) {
    setLineJump(null);
    if (lineJump?.documentId !== getActiveWorkspaceTab(workspaceRef.current).id)
      return;
    contextSelectionIntent.current++;
    headingNavigationRequest.current++;
    revealDocumentPosition(lineJump.documentId, position);
  }

  function showWorkspaceSearch() {
    if (
      folderWorkspace === null ||
      !workspaceSearchAvailable ||
      !recoveryReady ||
      busyRef.current ||
      editor.current?.isComposing()
    )
      return;
    closeDiscoveryMenus();
    focusWorkspaceFiles.current = false;
    setWorkspaceFilesVisibility("visible");
    setWorkspaceSearchFocusRequest((request) => request + 1);
  }

  function hideCompactWorkspaceFiles() {
    if (!getCompactWorkspace()) return;
    setWorkspaceFilesVisibility((visibility) =>
      visibility === "hidden" ? visibility : "collapsed-on-compact",
    );
    setOutlineOpen(false);
  }

  function returnToEditorFromWorkspaceFiles() {
    hideCompactWorkspaceFiles();
    editor.current?.focus();
  }

  function dismissWorkspaceOverlayForTarget(event: { target: EventTarget }) {
    if (
      event.target instanceof Element &&
      event.target.closest(".editor-toolbar, .editor-pane, .split-preview")
    )
      hideCompactWorkspaceFiles();
  }

  function toggleWorkspaceFiles() {
    if (folderWorkspace === null) return;
    closeDiscoveryMenus();
    focusWorkspaceFiles.current = workspaceFilesHidden;
    setWorkspaceFilesVisibility(workspaceFilesHidden ? "visible" : "hidden");
    if (!workspaceFilesHidden) {
      if (compactWorkspace) setOutlineOpen(false);
      editor.current?.focus();
    }
  }

  function locateWorkspaceEntry(entry: WorkspaceEntry | undefined) {
    if (!entry || !recoveryReady || busyRef.current) return;
    closeDiscoveryMenus();
    focusWorkspaceFiles.current = false;
    setWorkspaceFilesVisibility("visible");
    workspaceFileTree.current?.revealEntry(entry);
  }

  function openQuickOpenItem(item: QuickOpenItem) {
    if (busyRef.current) return;
    if (item.kind === "tab") {
      const current = workspaceRef.current;
      if (!current.tabs.some(({ id }) => id === item.id)) return;
      if (current.activeId === item.id) editor.current?.focus();
      else dispatchWorkspace({ type: "activate", id: item.id });
    } else if (item.kind === "recent") {
      void openDocument(item.path);
    } else if (folderWorkspaceRef.current?.root === item.root) {
      void openFolderDocument(item.entry);
    }
  }

  async function reopenClosedFile() {
    if (!recoveryReady || busyRef.current) return;
    const path = closedFilePathsRef.current[0];
    if (path === undefined) return;
    if (await openDocument(path, true)) {
      updateClosedFilePaths(
        closedFilePathsRef.current.filter((candidate) => candidate !== path),
      );
    }
  }

  async function openFolderWorkspace(initialRoot?: string) {
    if (!documentAdapter || !recoveryReady || busyRef.current) return;
    busyRef.current = true;
    closeDiscoveryMenus();
    setBusy(true);
    setNotice(null);
    try {
      const opened = await documentAdapter.openWorkspace(initialRoot);
      if (opened === null) return;
      cancelFolderSearch();
      focusWorkspaceFiles.current =
        opened.root !== folderWorkspace?.root || workspaceFilesHidden;
      setFolderWorkspace(opened);
      setWorkspaceFilesVisibility("visible");
      setRecentWorkspaces((paths) =>
        [opened.root, ...paths.filter((path) => path !== opened.root)].slice(
          0,
          10,
        ),
      );
      setWorkspaceSearchState({
        phase: "idle",
        matches: [],
        truncated: false,
      });
      setNotice(
        `已授权工作区“${opened.name}”，发现 ${opened.entries.length} 个条目。`,
      );
    } catch (error) {
      setNotice(`打开文件夹失败：${getErrorMessage(error)}`);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function refreshFolderWorkspace() {
    if (!documentAdapter || folderWorkspace === null || busy) return;
    setBusy(true);
    setNotice(null);
    try {
      const refreshed = await documentAdapter.refreshWorkspace(
        folderWorkspace.root,
      );
      setFolderWorkspace(refreshed);
      setNotice(`已刷新工作区，共 ${refreshed.entries.length} 个条目。`);
    } catch (error) {
      setNotice(`刷新工作区失败：${getErrorMessage(error)}`);
    } finally {
      setBusy(false);
    }
  }

  async function closeFolderWorkspace() {
    if (!documentAdapter || folderWorkspace === null || busy) return;
    setBusy(true);
    setNotice(null);
    try {
      cancelFolderSearch();
      await documentAdapter.closeWorkspace(folderWorkspace.root);
      setFolderWorkspace(null);
      setNotice("已关闭文件夹工作区；已打开文档仍可继续编辑和保存。");
    } catch (error) {
      setNotice(`关闭工作区失败：${getErrorMessage(error)}`);
    } finally {
      setBusy(false);
    }
  }

  function cancelFolderSearch() {
    const requestId = activeWorkspaceSearch.current;
    if (!documentAdapter || requestId === null) return;
    activeWorkspaceSearch.current = null;
    setWorkspaceSearchState((current) => ({
      ...current,
      phase: "cancelled",
    }));
    void documentAdapter.cancelWorkspaceSearch(requestId).catch((error) => {
      setNotice(`取消全局搜索失败：${getErrorMessage(error)}`);
    });
  }

  function startFolderSearch(query: string, options: WorkspaceSearchOptions) {
    if (!documentAdapter || folderWorkspace === null) return;
    cancelFolderSearch();
    const requestId = globalThis.crypto.randomUUID();
    activeWorkspaceSearch.current = requestId;
    setWorkspaceSearchState({
      phase: "searching",
      matches: [],
      truncated: false,
    });
    void documentAdapter
      .startWorkspaceSearch(folderWorkspace.root, requestId, query, options)
      .catch((error: unknown) => {
        if (activeWorkspaceSearch.current !== requestId) return;
        activeWorkspaceSearch.current = null;
        setWorkspaceSearchState({
          phase: "error",
          matches: [],
          truncated: false,
        });
        setNotice(`启动全局搜索失败：${getErrorMessage(error)}`);
      });
  }

  function revealDocumentLocation(
    documentId: string,
    text: string,
    location: SourceLineColumn,
  ) {
    revealDocumentPosition(
      documentId,
      documentPositionFromLineColumn(text, location.line, location.column),
    );
  }

  function revealDocumentPosition(documentId: string, position: number) {
    const target = editors.current.get(documentId);
    if (
      target !== undefined &&
      getActiveWorkspaceTab(workspaceRef.current).id === documentId &&
      !target.host.hidden
    ) {
      // Finish ready navigation before a later user selection or focus change.
      if (pendingLayoutAnchor.current?.editor === target.editor)
        pendingLayoutAnchor.current = null;
      target.editor.setMode(editorModeRef.current);
      pendingReveal.current = null;
      target.editor.revealPosition(position);
      const reveal = { ...target, position };
      readyPositionReveal.current = reveal;
      queueMicrotask(() => {
        if (readyPositionReveal.current === reveal)
          readyPositionReveal.current = null;
      });
    } else {
      pendingReveal.current = { documentId, position };
    }
  }

  async function navigateDocumentHeading(documentId: string, fragment: string) {
    const workspaceEditor = editors.current.get(documentId);
    if (
      !workspaceEditor ||
      workspaceEditor.host.hidden ||
      getActiveWorkspaceTab(workspaceRef.current).id !== documentId
    )
      return false;
    // Own focus before yielding: hiding the previous tab can blur its editor
    // on the next frame, which must not cancel this new tab's navigation.
    workspaceEditor.editor.focus();
    const request = ++headingNavigationRequest.current;
    const pendingMessage =
      fragment === "" ? "正在定位文档开头…" : `正在定位标题“#${fragment}”…`;
    const stillWanted = () =>
      request === headingNavigationRequest.current &&
      getActiveWorkspaceTab(workspaceRef.current).id === documentId &&
      editors.current.get(documentId) === workspaceEditor &&
      !workspaceEditor.host.hidden;
    setNotice(pendingMessage);
    try {
      const result = await workspaceEditor.editor.revealHeading(
        fragment,
        stillWanted,
      );
      if (request !== headingNavigationRequest.current) return false;
      setNotice((previous) =>
        previous !== pendingMessage
          ? previous
          : result === "cancelled"
            ? null
            : result === "revealed"
              ? fragment === ""
                ? "已定位到文档开头。"
                : `已定位到当前文档标题“#${fragment}”。`
              : `当前文档中不存在标题“#${fragment}”。`,
      );
      return result === "revealed";
    } catch (error) {
      if (request === headingNavigationRequest.current)
        setNotice((previous) =>
          previous === pendingMessage
            ? `定位标题失败：${getErrorMessage(error)}`
            : previous,
        );
      return false;
    }
  }

  async function finishLinkJump(source?: SourceScrollAnchor) {
    const jump = pendingLinkJump.current;
    if (jump === null) return;
    const { origin, documentId, fragment } = jump;
    const target = editors.current.get(documentId);
    if (workspaceRef.current.activeId !== documentId) {
      pendingLinkJump.current = null;
      origin?.position.dispose();
      return;
    }
    if (!target || target.host.hidden) return;
    pendingLinkJump.current = null;
    const revealed =
      fragment !== null &&
      (await navigateDocumentHeading(documentId, fragment));
    rememberLinkJump(
      origin,
      captureLinkLocation(documentId, { source, revealSelection: revealed }),
    );
  }

  async function activateMarkdownLink(
    documentId: string,
    target: string,
    preview?: SourceScrollAnchor,
  ) {
    if (linkNavigationBusy.current || pendingLinkJump.current !== null) return;
    const sourceTab = workspaceRef.current.tabs.find(
      (candidate) => candidate.id === documentId,
    );
    if (sourceTab === undefined) return;
    if (target.startsWith("#")) {
      const origin = captureLinkLocation(documentId, { preview });
      if (await navigateDocumentHeading(documentId, target.slice(1))) {
        rememberLinkJump(
          origin,
          captureLinkLocation(documentId, { revealSelection: true }),
        );
      } else origin?.position.dispose();
      return;
    }

    const protocol = /^([a-z][a-z0-9+.-]*):/iu.exec(target)?.[1]?.toLowerCase();
    if (protocol !== undefined) {
      if (!["http", "https", "mailto"].includes(protocol)) {
        setNotice(`已阻止不受支持的链接协议“${protocol}:”。`);
        return;
      }
      if (!documentAdapter) {
        setNotice("当前环境不能调用系统默认应用打开外部链接。");
        return;
      }
      linkNavigationBusy.current = true;
      try {
        await documentAdapter.openExternalUrl(target);
        setNotice("已交给系统默认应用打开外部链接。");
      } catch (error) {
        setNotice(`打开外部链接失败：${getErrorMessage(error)}`);
      } finally {
        linkNavigationBusy.current = false;
      }
      return;
    }

    const currentFolder = folderWorkspaceRef.current;
    if (
      !documentAdapter ||
      currentFolder === null ||
      sourceTab.session.path === null
    ) {
      setNotice("本地链接只能从当前已授权工作区中的文档打开。");
      return;
    }
    const sourcePath = sourceTab.session.path;
    const sourceEntry = currentFolder.entries.find(
      (entry) =>
        entry.kind === "file" &&
        pathIsWithinWorkspaceEntry(
          sourcePath,
          currentFolder.root,
          entry.relativePath,
        ),
    );
    if (sourceEntry === undefined) {
      setNotice("当前文档不属于已授权工作区，无法解析本地链接。");
      return;
    }

    const origin = captureLinkLocation(documentId, { preview });
    const root = currentFolder.root;
    let creatingTarget = false;
    linkNavigationBusy.current = true;
    try {
      const result = await documentAdapter.openWorkspaceLink(
        root,
        sourceEntry.relativePath,
        target,
      );
      let opened;
      if ("missingRelativePath" in result) {
        const relativePath = result.missingRelativePath;
        const isCurrentSource = () =>
          folderWorkspaceRef.current?.root === root &&
          workspaceRef.current.activeId === documentId &&
          getActiveWorkspaceTab(workspaceRef.current).session.path ===
            sourcePath;
        if (
          !isCurrentSource() ||
          busyRef.current ||
          !(await confirmAction(
            `找不到链接目标“${relativePath}”。要新建并打开这份 Markdown 文档吗？`,
          )) ||
          !isCurrentSource() ||
          busyRef.current
        ) {
          origin?.position.dispose();
          return;
        }
        creatingTarget = true;
        const document = await documentAdapter.createWorkspaceFile(
          root,
          relativePath,
        );
        void documentAdapter.refreshWorkspace(root).then(
          (refreshed) => {
            setFolderWorkspace((current) =>
              current?.root === root ? refreshed : current,
            );
          },
          (error) => {
            if (folderWorkspaceRef.current?.root === root)
              setNotice(
                `已新建链接文档，刷新工作区失败：${getErrorMessage(error)}`,
              );
          },
        );
        if (!isCurrentSource()) {
          origin?.position.dispose();
          return;
        }
        opened = { document, relativePath, fragment: null };
      } else opened = result;
      const decoded = acceptOpenedDocument(opened.document);
      const jump = {
        origin,
        documentId: decoded.session.id,
        fragment: opened.fragment || null,
      };
      pendingLinkJump.current = jump;
      if (workspaceRef.current.activeId === jump.documentId)
        window.requestAnimationFrame(() => {
          if (pendingLinkJump.current === jump)
            void finishLinkJumpRef.current();
        });
      refreshRecentDocuments();
      setNotice(
        `${creatingTarget ? "已新建" : "已打开"}链接文档：${opened.relativePath}`,
      );
    } catch (error) {
      origin?.position.dispose();
      setNotice(
        `${creatingTarget ? "新建链接文档" : "打开本地链接"}失败：${getErrorMessage(error)}`,
      );
    } finally {
      linkNavigationBusy.current = false;
    }
  }

  async function resolveWorkspaceImage(
    documentId: string,
    target: string,
  ): Promise<string | null> {
    const sourceTab = workspaceRef.current.tabs.find(
      (candidate) => candidate.id === documentId,
    );
    const currentFolder = folderWorkspaceRef.current;
    if (
      !documentAdapter ||
      sourceTab?.session.path === null ||
      sourceTab === undefined
    ) {
      return null;
    }
    const sourcePath = sourceTab.session.path;
    const sourceEntry = currentFolder?.entries.find(
      (entry) =>
        entry.kind === "file" &&
        pathIsWithinWorkspaceEntry(
          sourcePath,
          currentFolder.root,
          entry.relativePath,
        ),
    );
    return sourceEntry === undefined || currentFolder === null
      ? documentAdapter.readDocumentImage(sourcePath, target)
      : documentAdapter.readWorkspaceImage(
          currentFolder.root,
          sourceEntry.relativePath,
          target,
        );
  }

  function insertWorkspaceFileLink(entry: WorkspaceEntry, position?: number) {
    const workspace = folderWorkspaceRef.current;
    const owner = editor.current;
    const current = getActiveWorkspaceTab(workspaceRef.current);
    if (
      !workspace ||
      !owner ||
      busyRef.current ||
      current.session.readOnly ||
      current.id !== activeDocumentId ||
      owner.isComposing()
    )
      return false;
    const source = findWorkspaceDocumentEntry(workspace, current.session.path);
    const target = workspace.entries.find(
      (value) =>
        value.kind === "file" && value.relativePath === entry.relativePath,
    );
    if (
      !source ||
      !target ||
      target === source ||
      !isMarkdownPath(target.relativePath)
    )
      return false;
    const address = relativeWorkspaceDocumentLink(
      source.relativePath,
      target.relativePath,
    );
    if (
      !owner.insertDocumentLink(
        workspaceDocumentLinkLabel(target.name),
        address,
        position,
      )
    ) {
      setNotice("请在正文中放置光标，或选择可以添加链接的文字。");
      return false;
    }
    hideCompactWorkspaceFiles();
    setNotice(`已插入指向“${target.name}”的链接。`);
    return true;
  }

  async function openFolderDocument(
    entry: WorkspaceEntry,
    location?: { readonly line: number; readonly column: number },
  ): Promise<boolean> {
    if (
      !documentAdapter ||
      folderWorkspace === null ||
      entry.kind !== "file" ||
      busy
    )
      return false;
    setBusy(true);
    setNotice(null);
    try {
      const opened = await documentAdapter.openWorkspaceDocument(
        folderWorkspace.root,
        entry.relativePath,
      );
      const decoded = acceptOpenedDocument(opened);
      if (location !== undefined) {
        revealDocumentLocation(decoded.session.id, decoded.text, location);
      }
      refreshRecentDocuments();
      return true;
    } catch (error) {
      setNotice(`打开工作区文件失败：${getErrorMessage(error)}`);
      return false;
    } finally {
      setBusy(false);
    }
  }

  function openFolderSearchMatch(match: WorkspaceSearchMatch) {
    if (folderWorkspace === null) return;
    const entry = folderWorkspace.entries.find(
      (candidate) =>
        candidate.kind === "file" &&
        candidate.relativePath === match.relativePath,
    );
    if (entry === undefined) {
      setNotice("搜索结果对应的文件已不存在，请重新搜索。");
      return;
    }
    const openTab = workspaceRef.current.tabs.find(
      ({ session: tabSession }) =>
        tabSession.path !== null &&
        pathIsWithinWorkspaceEntry(
          tabSession.path,
          folderWorkspace.root,
          match.relativePath,
        ),
    );
    if (openTab !== undefined) {
      const text =
        editors.current.get(openTab.id)?.editor.getText() ??
        pendingTexts.current.get(openTab.id) ??
        "";
      dispatchWorkspace({ type: "activate", id: openTab.id });
      hideCompactWorkspaceFiles();
      revealDocumentLocation(openTab.id, text, match);
      setNotice(
        isDirty(openTab.session)
          ? "搜索结果来自磁盘版本；当前标签有未保存修改，已按原行列定位。"
          : null,
      );
      return;
    }
    void openFolderDocument(entry, {
      line: match.line,
      column: match.column,
    }).then((opened) => {
      if (opened) hideCompactWorkspaceFiles();
    });
  }

  async function createFolderDocument(relativePath: string): Promise<boolean> {
    if (!documentAdapter || folderWorkspace === null || busy) return false;
    setBusy(true);
    setNotice(null);
    try {
      const opened = await documentAdapter.createWorkspaceFile(
        folderWorkspace.root,
        relativePath,
      );
      acceptOpenedDocument(opened);
      const refreshed = await documentAdapter.refreshWorkspace(
        folderWorkspace.root,
      );
      setFolderWorkspace(refreshed);
      refreshRecentDocuments();
      setNotice(`已新建 Markdown 文档：${relativePath}`);
      return true;
    } catch (error) {
      setNotice(`新建文档失败：${getErrorMessage(error)}`);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function createFolderDirectory(relativePath: string): Promise<boolean> {
    if (!documentAdapter || folderWorkspace === null || busy) return false;
    setBusy(true);
    setNotice(null);
    try {
      await documentAdapter.createWorkspaceDirectory(
        folderWorkspace.root,
        relativePath,
      );
      const refreshed = await documentAdapter.refreshWorkspace(
        folderWorkspace.root,
      );
      setFolderWorkspace(refreshed);
      setNotice(`已新建文件夹：${relativePath}`);
      return true;
    } catch (error) {
      setNotice(`新建文件夹失败：${getErrorMessage(error)}`);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function revealCurrentImage(
    target: MarkdownImageTarget,
  ): Promise<void> {
    if (
      documentAdapter === undefined ||
      session.path === null ||
      target.source === null
    )
      return;
    const workspaceRoot =
      folderWorkspace !== null &&
      folderWorkspace.entries.some(
        (entry) =>
          entry.kind === "file" &&
          pathIsWithinWorkspaceEntry(
            session.path!,
            folderWorkspace.root,
            entry.relativePath,
          ),
      )
        ? folderWorkspace.root
        : undefined;
    try {
      await documentAdapter.revealDocumentImage(
        session.path,
        target.source,
        workspaceRoot,
      );
      setNotice("已在文件夹中显示图片。");
    } catch (error) {
      setNotice(`定位图片失败：${getErrorMessage(error)}`);
    }
  }

  async function importFolderImage(
    replaceTarget?: MarkdownImageTarget,
  ): Promise<boolean> {
    if (!documentAdapter || busy || session.path === null || session.readOnly) {
      setNotice("请先保存并打开一个可编辑的 Markdown 文档。");
      return false;
    }
    const sourcePath = session.path;
    const sourceEntry = folderWorkspace?.entries.find(
      (entry) =>
        entry.kind === "file" &&
        pathIsWithinWorkspaceEntry(
          sourcePath,
          folderWorkspace.root,
          entry.relativePath,
        ),
    );
    const sourceEditor = editors.current.get(activeDocumentId)?.editor;
    if (sourceEditor === undefined) {
      setNotice("当前文档尚未准备好，无法插入图片。");
      return false;
    }
    setBusy(true);
    setNotice(null);
    try {
      const imported =
        sourceEntry === undefined || folderWorkspace === null
          ? await documentAdapter.importDocumentImage(
              sourcePath,
              settings.imageAssetDirectory,
            )
          : await documentAdapter.importWorkspaceImage(
              folderWorkspace.root,
              sourceEntry.relativePath,
              settings.imageAssetDirectory,
            );
      if (imported === null) {
        setNotice("已取消导入图片。");
        return false;
      }
      if (
        !(replaceTarget === undefined
          ? sourceEditor.insertImageReference(
              imported.markdownPath,
              imported.suggestedAlt,
            )
          : sourceEditor.editImage(
              replaceTarget,
              replaceTarget.alt,
              imported.markdownPath,
            ))
      ) {
        throw new Error("图片源码已变化或文档不可编辑，请重新选择图片后操作");
      }
      if (sourceEntry !== undefined && folderWorkspace !== null) {
        const refreshed = await documentAdapter.refreshWorkspace(
          folderWorkspace.root,
        );
        setFolderWorkspace(refreshed);
      }
      setNotice(`已导入图片：${imported.relativePath}`);
      if (replaceTarget !== undefined) setImageOperations(null);
      return true;
    } catch (error) {
      setNotice(`导入图片失败：${getErrorMessage(error)}`);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function importWorkspaceImageFiles(
    documentId: string,
    files: readonly File[],
  ): Promise<void> {
    if (imageImportBusy.current || files.length === 0) return;
    const sourceTab = workspaceRef.current.tabs.find(
      (candidate) => candidate.id === documentId,
    );
    const currentFolder = folderWorkspaceRef.current;
    if (
      !documentAdapter ||
      sourceTab === undefined ||
      sourceTab.session.path === null ||
      sourceTab.session.readOnly
    ) {
      setNotice("请先保存并打开一个可编辑的 Markdown 文档，再导入图片。");
      return;
    }
    const sourcePath = sourceTab.session.path;
    const sourceEntry = currentFolder?.entries.find(
      (entry) =>
        entry.kind === "file" &&
        pathIsWithinWorkspaceEntry(
          sourcePath,
          currentFolder.root,
          entry.relativePath,
        ),
    );
    const sourceEditor = editors.current.get(documentId)?.editor;
    if (sourceEditor === undefined) {
      setNotice("当前文档尚未准备好，无法插入图片。");
      return;
    }

    imageImportBusy.current = true;
    setBusy(true);
    setNotice(null);
    let importedCount = 0;
    try {
      for (const [index, file] of files.entries()) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const fileName = importedImageFileName(file, index);
        const imported =
          sourceEntry === undefined || currentFolder === null
            ? await documentAdapter.importDocumentImageData(
                sourcePath,
                fileName,
                bytes,
                settingsRef.current.imageAssetDirectory,
              )
            : await documentAdapter.importWorkspaceImageData(
                currentFolder.root,
                sourceEntry.relativePath,
                fileName,
                bytes,
                settingsRef.current.imageAssetDirectory,
              );
        if (
          !sourceEditor.insertImageReference(
            imported.markdownPath,
            imported.suggestedAlt,
          )
        ) {
          throw new Error("无法在当前文档中插入图片引用");
        }
        importedCount += 1;
      }
      if (sourceEntry !== undefined && currentFolder !== null) {
        const refreshed = await documentAdapter.refreshWorkspace(
          currentFolder.root,
        );
        setFolderWorkspace(refreshed);
      }
      setNotice(`已导入 ${importedCount} 张图片。`);
    } catch (error) {
      if (
        importedCount > 0 &&
        sourceEntry !== undefined &&
        currentFolder !== null
      ) {
        try {
          const refreshed = await documentAdapter.refreshWorkspace(
            currentFolder.root,
          );
          setFolderWorkspace(refreshed);
        } catch {
          // Preserve the primary import error; the watcher can still refresh.
        }
      }
      setNotice(
        `${importedCount > 0 ? `已导入 ${importedCount} 张；` : ""}图片导入失败：${getErrorMessage(error)}`,
      );
    } finally {
      imageImportBusy.current = false;
      setBusy(false);
    }
  }

  async function importNativeDroppedImage(path: string): Promise<void> {
    if (!documentAdapter || imageImportBusy.current) return;
    const current = workspaceRef.current;
    const sourceTab = current.tabs.find((tab) => tab.id === current.activeId);
    const sourceEditor = editors.current.get(current.activeId)?.editor;
    if (
      sourceTab?.session.path === null ||
      sourceTab === undefined ||
      sourceTab.session.readOnly ||
      sourceEditor === undefined
    ) {
      setNotice("请先保存并打开一个可编辑的 Markdown 文档，再拖入图片。");
      return;
    }
    imageImportBusy.current = true;
    setBusy(true);
    setNotice(null);
    try {
      const imported = await documentAdapter.importDroppedDocumentImage(
        sourceTab.session.path,
        path,
        settingsRef.current.imageAssetDirectory,
        folderWorkspaceRef.current !== null &&
          workspaceRelativeDocumentPath(
            folderWorkspaceRef.current.root,
            sourceTab.session.path,
          ) !== null
          ? folderWorkspaceRef.current.root
          : undefined,
      );
      if (
        !sourceEditor.insertImageReference(
          imported.markdownPath,
          imported.suggestedAlt,
        )
      ) {
        throw new Error("无法在当前文档中插入图片引用");
      }
      const currentFolder = folderWorkspaceRef.current;
      if (currentFolder !== null) {
        const refreshed = await documentAdapter.refreshWorkspace(
          currentFolder.root,
        );
        setFolderWorkspace(refreshed);
      }
      setNotice(`已导入图片：${imported.relativePath}`);
    } catch (error) {
      setNotice(`拖入图片失败：${getErrorMessage(error)}`);
    } finally {
      imageImportBusy.current = false;
      setBusy(false);
    }
  }

  async function inspectFolderImages(): Promise<WorkspaceImageInspection | null> {
    if (!documentAdapter || folderWorkspace === null || busy) return null;
    setBusy(true);
    setNotice(null);
    try {
      const inspection = await documentAdapter.inspectWorkspaceImages(
        folderWorkspace.root,
      );
      setNotice(
        inspection.issues.length === 0
          ? "未发现失效或不可预览的本地图片引用。"
          : `发现 ${inspection.issues.length} 个图片引用问题。`,
      );
      return inspection;
    } catch (error) {
      setNotice(`检查图片引用失败：${getErrorMessage(error)}`);
      return null;
    } finally {
      setBusy(false);
    }
  }

  function openFolderImageIssue(issue: WorkspaceImageIssue) {
    if (folderWorkspace === null) return;
    const entry = folderWorkspace.entries.find(
      (candidate) =>
        candidate.kind === "file" &&
        candidate.relativePath === issue.documentRelativePath,
    );
    if (entry === undefined) {
      setNotice("图片引用所在文档已不存在，请重新检查。");
      return;
    }
    void openFolderDocument(entry, {
      line: issue.line,
      column: issue.column,
    });
  }

  function entryHasDirtyDocument(entry: WorkspaceEntry): boolean {
    if (folderWorkspace === null) return false;
    return workspaceRef.current.tabs.some(
      ({ session: tabSession }) =>
        tabSession.path !== null &&
        isDirty(tabSession) &&
        pathIsWithinWorkspaceEntry(
          tabSession.path,
          folderWorkspace.root,
          entry.relativePath,
        ),
    );
  }

  function entryHasOpenDocument(entry: WorkspaceEntry): boolean {
    if (folderWorkspace === null) return false;
    return workspaceRef.current.tabs.some(
      ({ session: tabSession }) =>
        tabSession.path !== null &&
        pathIsWithinWorkspaceEntry(
          tabSession.path,
          folderWorkspace.root,
          entry.relativePath,
        ),
    );
  }

  function tabsReferencingWorkspaceUpdates(
    root: string,
    updates: readonly { readonly documentRelativePath: string }[],
  ) {
    return workspaceRef.current.tabs.filter(
      ({ session }) =>
        session.path !== null &&
        updates.some((update) =>
          pathIsWithinWorkspaceEntry(
            session.path!,
            root,
            update.documentRelativePath,
          ),
        ),
    );
  }

  function tabsReferencingImageMove(
    root: string,
    sourceRelativePath: string,
    updates: readonly { readonly documentRelativePath: string }[],
  ) {
    const affected = new Set(tabsReferencingWorkspaceUpdates(root, updates));
    for (const tab of workspaceRef.current.tabs) {
      if (affected.has(tab)) continue;
      const relative = workspaceRelativeDocumentPath(root, tab.session.path);
      if (relative === null) continue;
      const text =
        editors.current.get(tab.id)?.editor.getText() ??
        pendingTexts.current.get(tab.id);
      if (text === undefined || text.length > 4 * 1024 * 1024)
        throw new Error("打开文档无法完整检查图片引用，请先保存后重试。");
      const template = document.createElement("template");
      template.innerHTML = renderMarkdownToSafeHtml(text);
      if (
        Array.from(template.content.querySelectorAll("img[src]")).some(
          (image) =>
            workspaceImageReferenceMatches(
              relative,
              sourceRelativePath,
              image.getAttribute("src")!,
              /^[a-z]:|^[\\/]{2}/iu.test(root),
            ),
        )
      )
        affected.add(tab);
    }
    return [...affected];
  }

  async function moveFolderEntry(
    entry: WorkspaceEntry,
    destinationRelativePath: string,
  ): Promise<boolean> {
    if (!documentAdapter || folderWorkspace === null || busy) return false;
    if (autoSaveInFlight.current) {
      setNotice("自动保存正在完成，请稍后再移动。");
      return false;
    }
    const sourceRelativePath = entry.relativePath;
    if (entryHasDirtyDocument(entry)) {
      setNotice("该条目包含未保存的已打开文档；请先保存，再移动或重命名。");
      return false;
    }
    setBusy(true);
    setNotice(null);
    let linkSync: OpenLinkSync | null = null;
    try {
      let relocations: readonly {
        readonly fromPath: string;
        readonly toPath: string;
      }[] = [];
      let updatedReferenceCount = 0;
      let updatedReferenceKind = "";
      if (isWorkspaceImageEntry(entry)) {
        const preview = await documentAdapter.previewWorkspaceImageMove(
          folderWorkspace.root,
          sourceRelativePath,
          destinationRelativePath,
        );
        if (preview.truncated) {
          setNotice("图片引用预览达到安全上限；未移动图片，也未改写任何文档。");
          return false;
        }
        if (preview.updates.length > 0) {
          const documentCount = new Set(
            preview.updates.map((update) => update.documentRelativePath),
          ).size;
          const examples = preview.updates
            .slice(0, 5)
            .map(
              (update) =>
                `${update.documentRelativePath}:${update.line}:${update.column}\n${update.fromTarget} → ${update.toTarget}`,
            )
            .join("\n\n");
          const remainder = preview.updates.length - 5;
          const shouldRewrite = await confirmAction(
            `移动图片将更新 ${documentCount} 个文档中的 ${preview.updates.length} 个引用：\n\n${examples}${remainder > 0 ? `\n\n另有 ${remainder} 个引用…` : ""}\n\n确定继续吗？`,
          );
          if (!shouldRewrite) return false;
        }
        linkSync = await prepareOpenLinkSync(
          openLinkSyncContext(),
          tabsReferencingImageMove(
            folderWorkspace.root,
            sourceRelativePath,
            preview.updates,
          ),
          workspaceRef.current.tabs,
        );
        if (
          Object.keys(linkSync.fingerprints).some(
            (path) =>
              !preview.updates.some((update) =>
                pathIsWithinWorkspaceEntry(
                  path,
                  folderWorkspace.root,
                  update.documentRelativePath,
                ),
              ),
          )
        )
          throw new Error(
            "打开文档的图片引用不在已确认的图片计划中，请检查地址后重试。",
          );
        const updatedDocuments =
          await documentAdapter.moveWorkspaceImageWithReferences(
            folderWorkspace.root,
            sourceRelativePath,
            destinationRelativePath,
            {
              expectedPreview: preview,
              openDocumentFingerprints: linkSync.fingerprints,
            },
          );
        linkSync.apply(updatedDocuments.openUpdates);
        updatedReferenceCount = preview.updates.length;
        updatedReferenceKind = "图片引用";
        if (updatedDocuments.changedDocuments.length > 0)
          refreshRecentDocuments();
      } else if (
        isWorkspaceMarkdownEntry(entry) ||
        entry.kind === "directory"
      ) {
        const preview = await documentAdapter.previewWorkspaceDocumentMove(
          folderWorkspace.root,
          sourceRelativePath,
          destinationRelativePath,
        );
        if (preview.truncated) {
          setNotice("文档链接更新预览达到安全上限；未移动或改写任何文档。");
          return false;
        }
        if (preview.updates.length === 0) {
          relocations = await documentAdapter.moveWorkspaceEntry(
            folderWorkspace.root,
            sourceRelativePath,
            destinationRelativePath,
          );
        }
        if (preview.updates.length > 0) {
          const documentCount = new Set(
            preview.updates.map((update) => update.documentRelativePath),
          ).size;
          const examples = preview.updates
            .slice(0, 5)
            .map(
              (update) =>
                `${update.documentRelativePath}:${update.line}:${update.column}\n${update.fromTarget} → ${update.toTarget}`,
            )
            .join("\n\n");
          const remainder = preview.updates.length - 5;
          const shouldRewrite = await confirmAction(
            `移动${entry.kind === "directory" ? "目录" : "文档"}将更新 ${documentCount} 个文档中的 ${preview.updates.length} 个链接：\n\n${examples}${remainder > 0 ? `\n\n另有 ${remainder} 个链接…` : ""}\n\n确定继续吗？`,
          );
          if (!shouldRewrite) return false;
        }
        if (preview.updates.length > 0) {
          const affectedTabs = workspaceRef.current.tabs.filter(
            ({ session: current }) =>
              current.path !== null &&
              (pathIsWithinWorkspaceEntry(
                current.path,
                folderWorkspace.root,
                sourceRelativePath,
              ) ||
                preview.updates.some((update) =>
                  pathIsWithinWorkspaceEntry(
                    current.path!,
                    folderWorkspace.root,
                    update.documentRelativePath,
                  ),
                )),
          );
          linkSync = await prepareOpenLinkSync(
            openLinkSyncContext(),
            affectedTabs,
          );
          const moved = await documentAdapter.moveWorkspaceDocumentWithLinks(
            folderWorkspace.root,
            sourceRelativePath,
            destinationRelativePath,
            {
              expectedPreview: preview,
              openDocumentFingerprints: linkSync.fingerprints,
            },
          );
          linkSync.apply(moved.openUpdates);
        }
        updatedReferenceCount = preview.updates.length;
        updatedReferenceKind = "文档链接";
      } else {
        relocations = await documentAdapter.moveWorkspaceEntry(
          folderWorkspace.root,
          sourceRelativePath,
          destinationRelativePath,
        );
      }
      if (relocations.length > 0) {
        dispatchWorkspace({ type: "relocate", relocations });
      }
      const refreshed = await documentAdapter.refreshWorkspace(
        folderWorkspace.root,
      );
      setFolderWorkspace(refreshed);
      refreshRecentDocuments();
      setNotice(
        updatedReferenceCount === 0
          ? `已移动“${sourceRelativePath}”到“${destinationRelativePath}”。`
          : `已移动“${sourceRelativePath}”到“${destinationRelativePath}”，并更新 ${updatedReferenceCount} 个${updatedReferenceKind}。`,
      );
      return true;
    } catch (error) {
      setNotice(`移动工作区条目失败：${getErrorMessage(error)}`);
      return false;
    } finally {
      linkSync?.unlock();
      setBusy(false);
    }
  }

  async function copyFolderEntry(
    entry: WorkspaceEntry,
    destinationRelativePath: string,
  ): Promise<boolean> {
    if (!documentAdapter || folderWorkspace === null || busy) return false;
    if (entryHasDirtyDocument(entry)) {
      setNotice("该条目包含未保存的已打开文档；请先保存，再复制磁盘版本。");
      return false;
    }
    setBusy(true);
    setNotice(null);
    try {
      await documentAdapter.copyWorkspaceEntry(
        folderWorkspace.root,
        entry.relativePath,
        destinationRelativePath,
      );
      const refreshed = await documentAdapter.refreshWorkspace(
        folderWorkspace.root,
      );
      setFolderWorkspace(refreshed);
      setNotice(
        `已复制“${entry.relativePath}”到“${destinationRelativePath}”。`,
      );
      return true;
    } catch (error) {
      setNotice(`复制工作区条目失败：${getErrorMessage(error)}`);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function copyFolderImageWithReferences(
    entry: WorkspaceEntry,
    destinationRelativePath: string,
  ): Promise<boolean> {
    if (
      !documentAdapter ||
      folderWorkspace === null ||
      busy ||
      !isWorkspaceImageEntry(entry)
    ) {
      return false;
    }
    if (autoSaveInFlight.current) {
      setNotice("自动保存正在完成，请稍后再整理图片。");
      return false;
    }
    const sourceRelativePath = entry.relativePath;
    setBusy(true);
    setNotice(null);
    let linkSync: OpenLinkSync | null = null;
    try {
      const preview = await documentAdapter.previewWorkspaceImageMove(
        folderWorkspace.root,
        sourceRelativePath,
        destinationRelativePath,
      );
      if (preview.truncated) {
        setNotice("图片引用预览达到安全上限；未复制图片，也未改写任何文档。");
        return false;
      }
      const documentCount = new Set(
        preview.updates.map((update) => update.documentRelativePath),
      ).size;
      const examples = preview.updates
        .slice(0, 5)
        .map(
          (update) =>
            `${update.documentRelativePath}:${update.line}:${update.column}\n${update.fromTarget} → ${update.toTarget}`,
        )
        .join("\n\n");
      const remainder = preview.updates.length - 5;
      const shouldRewrite = await confirmAction(
        preview.updates.length === 0
          ? "当前没有引用指向该图片。仍要创建图片副本吗？"
          : `复制图片将切换 ${documentCount} 个文档中的 ${preview.updates.length} 个引用：\n\n${examples}${remainder > 0 ? `\n\n另有 ${remainder} 个引用…` : ""}\n\n原图片会保留，确定继续吗？`,
      );
      if (!shouldRewrite) return false;
      linkSync = await prepareOpenLinkSync(
        openLinkSyncContext(),
        tabsReferencingWorkspaceUpdates(folderWorkspace.root, preview.updates),
        workspaceRef.current.tabs,
      );
      const result = await documentAdapter.copyWorkspaceImageWithReferences(
        folderWorkspace.root,
        sourceRelativePath,
        destinationRelativePath,
        {
          expectedPreview: preview,
          openDocumentFingerprints: linkSync.fingerprints,
        },
      );
      linkSync.apply(result.openUpdates);
      const refreshed = await documentAdapter.refreshWorkspace(
        folderWorkspace.root,
      );
      setFolderWorkspace(refreshed);
      refreshRecentDocuments();
      setNotice(
        `已复制“${sourceRelativePath}”到“${destinationRelativePath}”，并切换 ${preview.updates.length} 个图片引用。`,
      );
      return true;
    } catch (error) {
      setNotice(`复制图片并切换引用失败：${getErrorMessage(error)}`);
      return false;
    } finally {
      linkSync?.unlock();
      setBusy(false);
    }
  }

  async function consolidateFolderImages(
    destinationRelativePath: string,
  ): Promise<boolean> {
    if (!documentAdapter || folderWorkspace === null || busy) return false;
    if (autoSaveInFlight.current) {
      setNotice("自动保存正在完成，请稍后再整理图片。");
      return false;
    }
    setBusy(true);
    setNotice(null);
    let linkSync: OpenLinkSync | null = null;
    try {
      const preview = await documentAdapter.previewWorkspaceImageConsolidation(
        folderWorkspace.root,
        destinationRelativePath,
      );
      if (preview.truncated) {
        setNotice("图片归拢预览达到安全上限；未复制图片，也未改写任何文档。");
        return false;
      }
      if (preview.copies.length === 0) {
        setNotice(`所有本地引用图片都已位于“${destinationRelativePath}”中。`);
        return true;
      }
      const examples = preview.copies
        .slice(0, 5)
        .map(
          (copy) =>
            `${copy.sourceRelativePath} → ${copy.destinationRelativePath}（${copy.referenceCount} 处引用）`,
        )
        .join("\n");
      const remainder = preview.copies.length - 5;
      const documentCount = new Set(
        preview.updates.map((update) => update.documentRelativePath),
      ).size;
      const confirmed = await confirmAction(
        `将复制 ${preview.copies.length} 张图片到“${destinationRelativePath}”，并切换 ${documentCount} 个文档中的 ${preview.updates.length} 个引用：\n\n${examples}${remainder > 0 ? `\n另有 ${remainder} 张图片…` : ""}\n\n原图片会保留，确定继续吗？`,
      );
      if (!confirmed) return false;
      linkSync = await prepareOpenLinkSync(
        openLinkSyncContext(),
        tabsReferencingWorkspaceUpdates(folderWorkspace.root, preview.updates),
        workspaceRef.current.tabs,
      );
      const result = await documentAdapter.consolidateWorkspaceImages(
        folderWorkspace.root,
        destinationRelativePath,
        preview,
        linkSync.fingerprints,
      );
      linkSync.apply(result.openUpdates);
      const refreshed = await documentAdapter.refreshWorkspace(
        folderWorkspace.root,
      );
      setFolderWorkspace(refreshed);
      refreshRecentDocuments();
      setNotice(
        `已归拢 ${preview.copies.length} 张图片，并切换 ${preview.updates.length} 个引用。`,
      );
      return true;
    } catch (error) {
      setNotice(`归拢工作区图片失败：${getErrorMessage(error)}`);
      return false;
    } finally {
      linkSync?.unlock();
      setBusy(false);
    }
  }

  async function deleteFolderEntry(entry: WorkspaceEntry): Promise<boolean> {
    if (!documentAdapter || folderWorkspace === null || busy) return false;
    if (entryHasOpenDocument(entry)) {
      setNotice("该条目仍在标签页中打开；请先关闭相关文档。");
      return false;
    }
    if (
      isWorkspaceImageEntry(entry) &&
      workspaceRef.current.tabs.some(({ session: tabSession }) => {
        const tabPath = tabSession.path;
        return (
          tabPath !== null &&
          isDirty(tabSession) &&
          folderWorkspace.entries.some(
            (candidate) =>
              candidate.kind === "file" &&
              pathIsWithinWorkspaceEntry(
                tabPath,
                folderWorkspace.root,
                candidate.relativePath,
              ),
          )
        );
      })
    ) {
      setNotice("工作区仍有未保存文档；请先保存，以便准确扫描其中的图片引用。");
      return false;
    }
    let imageReferences: Awaited<
      ReturnType<DocumentAdapter["inspectWorkspaceImageReferences"]>
    >["references"] = [];
    if (isWorkspaceImageEntry(entry)) {
      setBusy(true);
      setNotice(null);
      try {
        const inspection =
          await documentAdapter.inspectWorkspaceImageReferences(
            folderWorkspace.root,
            entry.relativePath,
          );
        if (inspection.truncated) {
          setNotice("图片引用扫描达到安全上限；未删除图片。");
          return false;
        }
        imageReferences = inspection.references;
      } catch (error) {
        setNotice(`扫描图片引用失败：${getErrorMessage(error)}`);
        return false;
      } finally {
        setBusy(false);
      }
    }
    try {
      const referencePreview = imageReferences
        .slice(0, 5)
        .map(
          (reference) =>
            `${reference.documentRelativePath}:${reference.line}:${reference.column}\n${reference.target}`,
        )
        .join("\n\n");
      const remainder = imageReferences.length - 5;
      const shouldDelete = await confirmAction(
        imageReferences.length === 0
          ? `确定要将“${entry.relativePath}”移到系统回收站吗？可以从回收站恢复。`
          : `“${entry.relativePath}”仍被 ${imageReferences.length} 处引用。删除后这些 Markdown 引用会失效：\n\n${referencePreview}${remainder > 0 ? `\n\n另有 ${remainder} 处引用…` : ""}\n\n确定仍要移到系统回收站吗？`,
      );
      if (!shouldDelete) return false;
    } catch (error) {
      setNotice(`无法显示删除确认：${getErrorMessage(error)}`);
      return false;
    }
    setBusy(true);
    setNotice(null);
    try {
      if (isWorkspaceImageEntry(entry)) {
        await documentAdapter.deleteWorkspaceImage(
          folderWorkspace.root,
          entry.relativePath,
          imageReferences,
        );
      } else {
        await documentAdapter.deleteWorkspaceEntry(
          folderWorkspace.root,
          entry.relativePath,
        );
      }
      const refreshed = await documentAdapter.refreshWorkspace(
        folderWorkspace.root,
      );
      setFolderWorkspace(refreshed);
      refreshRecentDocuments();
      setNotice(`已将“${entry.relativePath}”移到系统回收站。`);
      return true;
    } catch (error) {
      setNotice(`删除工作区条目失败：${getErrorMessage(error)}`);
      return false;
    } finally {
      setBusy(false);
    }
  }

  function newDocument() {
    if (standbyDocumentIdRef.current !== null) {
      updateStandbyDocumentId(null);
      editor.current?.focus();
      setNotice(null);
      return;
    }
    const document: DecodedDocument = {
      text: "",
      session: createUntitledSession(globalThis.crypto.randomUUID()),
    };
    pendingTexts.current.set(document.session.id, document.text);
    dispatchWorkspace({ type: "add", session: document.session });
    setNotice(null);
  }

  function createUtf8EditableCopy() {
    if (busy || !recoveryReady || standby || !session.readOnly) return;
    const sourceText =
      editor.current?.getText() ?? pendingTexts.current.get(activeDocumentId);
    if (sourceText === undefined) return;
    const normalizedText = normalizeLineEndings(sourceText, session.lineEnding);
    const baseSession = createUntitledSession(globalThis.crypto.randomUUID());
    const copySession: DocumentSession = {
      ...baseSession,
      lineEnding: session.lineEnding,
      hasFinalNewline:
        normalizedText.endsWith("\n") || normalizedText.endsWith("\r"),
      currentRevision: normalizedText.length > 0 ? 1 : 0,
    };
    pendingTexts.current.set(copySession.id, normalizedText);
    dispatchWorkspace({ type: "add", session: copySession });
    setNotice(
      "已创建 UTF-8 可编辑副本，原只读文件未改动；请使用“另存为”保存。",
    );
  }

  async function installPlugin(rawPackage: unknown): Promise<string> {
    const installed = await installPluginPackage(pluginRegistry, rawPackage);
    savePluginRegistry(installed.state);
    setPluginRegistry(installed.state);
    const { name, version } = installed.record.pkg.manifest;
    const message = installed.replaced
      ? `已更新插件“${name}”（v${version}）；如完整性已变化，旧授权已自动撤销。`
      : `已安装插件“${name}”（v${version}），默认未授予权限，请按需勾选授权。`;
    setNotice(message);
    return message;
  }

  function updatePluginGrant(
    pluginId: string,
    permissions: readonly PluginPermission[],
  ): string | null {
    try {
      const next = setPluginPermissions(pluginRegistry, pluginId, permissions);
      savePluginRegistry(next);
      setPluginRegistry(next);
      return null;
    } catch (error) {
      return getErrorMessage(error);
    }
  }

  function removePlugin(pluginId: string): string | null {
    try {
      const next = uninstallPlugin(pluginRegistry, pluginId);
      savePluginRegistry(next);
      setPluginRegistry(next);
      return null;
    } catch (error) {
      return getErrorMessage(error);
    }
  }

  async function runInstalledPlugin(
    pluginId: string,
  ): Promise<PluginRunFeedback> {
    if (busy || !recoveryReady || standby || runningPluginId !== null) {
      return { ok: false, message: "当前无法运行插件，请稍后再试。" };
    }
    const installed = pluginRegistry.plugins.find(
      (item) => item.pkg.manifest.id === pluginId,
    );
    if (installed === undefined) {
      return { ok: false, message: "未找到指定的已安装插件。" };
    }
    const targetDocumentId = activeDocumentId;
    const targetEditor = editor.current;
    if (targetEditor === null) {
      return { ok: false, message: "当前没有可访问的活动文档。" };
    }
    const grant = getEffectivePluginGrant(pluginRegistry, pluginId);
    setRunningPluginId(pluginId);
    try {
      const result = await runIsolatedPlugin(installed.pkg, grant, {
        readActiveDocument: (): Promise<PluginDocumentSnapshot | null> => {
          const activeTab = workspaceRef.current.tabs.find(
            (tab) => tab.id === targetDocumentId,
          );
          const mounted = editors.current.get(targetDocumentId);
          if (
            workspaceRef.current.activeId !== targetDocumentId ||
            activeTab === undefined ||
            mounted?.editor !== targetEditor
          ) {
            return Promise.resolve(null);
          }
          return Promise.resolve({
            id: activeTab.session.id,
            path: activeTab.session.path,
            text: targetEditor.getText(),
            revision: activeTab.session.currentRevision,
            readOnly: activeTab.session.readOnly,
          });
        },
        applyDocumentEdits: (
          request: PluginEditRequest,
        ): Promise<PluginDocumentSnapshot> => {
          const activeTab = workspaceRef.current.tabs.find(
            (tab) => tab.id === targetDocumentId,
          );
          const mounted = editors.current.get(targetDocumentId);
          if (
            workspaceRef.current.activeId !== targetDocumentId ||
            activeTab === undefined ||
            mounted?.editor !== targetEditor
          ) {
            return Promise.reject(
              new Error("活动文档已切换，已取消插件编辑。"),
            );
          }
          if (activeTab.session.readOnly) {
            return Promise.reject(
              new Error("当前文档为只读模式，插件无法修改。"),
            );
          }
          if (activeTab.session.currentRevision !== request.expectedRevision) {
            return Promise.reject(
              new Error("文档修订号已变化，已拒绝过期插件编辑。"),
            );
          }
          const currentText = targetEditor.getText();
          for (const edit of request.edits) {
            if (edit.to > currentText.length) {
              return Promise.reject(
                new Error("插件编辑区间超出当前文档长度。"),
              );
            }
          }
          targetEditor.applyTextChange(
            request.edits.map(({ from, to, insert }) => ({ from, to, insert })),
            "plugin",
          );
          const updatedTab = workspaceRef.current.tabs.find(
            (tab) => tab.id === targetDocumentId,
          );
          const nextRevision =
            updatedTab?.session.currentRevision ??
            activeTab.session.currentRevision + 1;
          return Promise.resolve({
            id: activeTab.session.id,
            path: activeTab.session.path,
            text: targetEditor.getText(),
            revision: nextRevision,
            readOnly:
              updatedTab?.session.readOnly ?? activeTab.session.readOnly,
          });
        },
      });
      const message =
        result.notice ??
        (result.editCount > 0
          ? `插件“${result.pluginName}”已应用 ${result.editCount} 次局部编辑，可撤销。`
          : `插件“${result.pluginName}”已执行完成。`);
      setNotice(message);
      return { ok: true, message };
    } catch (error) {
      const message = `插件“${installed.pkg.manifest.name}”运行失败：${getErrorMessage(error)}`;
      setNotice(message);
      return { ok: false, message };
    } finally {
      setRunningPluginId(null);
    }
  }

  async function closeDocument(id: string, focusEditor = false) {
    if (busyRef.current || pendingDocumentCloses.current.has(id)) return;
    const requested = workspaceRef.current.tabs.find((tab) => tab.id === id);
    if (requested === undefined) return;
    pendingDocumentCloses.current.add(id);
    try {
      if (isDirty(requested.session)) {
        const text =
          editors.current.get(id)?.editor.getText() ??
          pendingTexts.current.get(id);
        try {
          const shouldClose = await confirmAction(
            `“${getDocumentName(requested.session.path)}”尚未保存。确定要关闭并放弃更改吗？`,
          );
          if (!shouldClose) return;
        } catch (error) {
          setNotice(`无法显示关闭确认：${getErrorMessage(error)}`);
          return;
        }
        const latest = workspaceRef.current.tabs.find((tab) => tab.id === id);
        if (!latest) return;
        const latestText =
          editors.current.get(id)?.editor.getText() ??
          pendingTexts.current.get(id);
        if (
          latest.session.path !== requested.session.path ||
          latest.session.currentRevision !==
            requested.session.currentRevision ||
          latestText !== text
        ) {
          setNotice(
            "文档在关闭确认期间已变化，已保留最新内容。请重新关闭以确认。",
          );
          return;
        }
      }
      if (busyRef.current) return;
      // Confirmation can outlive tab additions, removals or activation changes.
      const currentWorkspace = workspaceRef.current;
      const tab = currentWorkspace.tabs.find(
        (candidate) => candidate.id === id,
      );
      if (!tab) return;
      const closingEditor = editors.current.get(id);
      closingEditor?.editor.destroy();
      closingEditor?.host.remove();
      if (editor.current === closingEditor?.editor) editor.current = null;
      editors.current.delete(id);
      pendingTexts.current.delete(id);
      pendingPositions.current.delete(id);
      clearDocumentConflict(id);
      lastRecoverySignature.current = null;

      if (currentWorkspace.tabs.length === 1) {
        const replacement = createUntitledSession(
          globalThis.crypto.randomUUID(),
        );
        pendingTexts.current.set(replacement.id, "");
        updateStandbyDocumentId(replacement.id);
        dispatchWorkspace({ type: "replace", session: replacement });
      } else {
        const remainingTabs = currentWorkspace.tabs.filter(
          (candidate) => candidate.id !== id,
        );
        pendingTabFocusId.current = focusEditor
          ? null
          : currentWorkspace.activeId === id
            ? (remainingTabs[
                Math.min(
                  currentWorkspace.tabs.findIndex(
                    (candidate) => candidate.id === id,
                  ),
                  remainingTabs.length - 1,
                )
              ]?.id ?? null)
            : currentWorkspace.activeId;
        dispatchWorkspace({ type: "close", id });
      }
      if (documentAdapter && tab.session.path !== null) {
        const path = tab.session.path;
        updateClosedFilePaths(
          rememberClosedFile(closedFilePathsRef.current, path),
        );
        const release = Promise.resolve().then(() =>
          documentAdapter.releaseDocumentAuthorization(path, true),
        );
        closingFileReleases.current.set(path, release);
        try {
          await release;
        } catch (error) {
          setNotice(
            `关闭了标签页，但释放文件授权失败：${getErrorMessage(error)}`,
          );
          return;
        } finally {
          if (closingFileReleases.current.get(path) === release)
            closingFileReleases.current.delete(path);
        }
      }
      setNotice(null);
    } finally {
      pendingDocumentCloses.current.delete(id);
    }
  }

  function closeActiveDocument() {
    const id = workspaceRef.current.activeId;
    if (
      !recoveryReady ||
      standbyDocumentIdRef.current === id ||
      editor.current?.isComposing()
    )
      return;
    void closeDocument(id, true);
  }

  function navigateDocument(direction: -1 | 1) {
    if (
      busyRef.current ||
      !recoveryReady ||
      standbyDocumentIdRef.current !== null ||
      editor.current?.isComposing()
    )
      return;
    setTabMenu(null);
    document
      .querySelectorAll<HTMLDetailsElement>(
        ".titlebar-actions > details[open], .editor-toolbar details[open]",
      )
      .forEach((menu) => {
        menu.open = false;
      });
    // Derive each move inside the reducer, including multiple queued moves
    // before React has committed the next workspace reference.
    dispatchWorkspace({ type: "cycle", direction });
  }

  function activateTabAt(index: number) {
    const tab = workspaceRef.current.tabs[index];
    if (tab === undefined || busy) return;
    dispatchWorkspace({ type: "activate", id: tab.id });
    window.requestAnimationFrame(() => {
      document.getElementById(`workspace-tab-${index}`)?.focus();
    });
  }

  function handleTabKeyDown(
    event: ReactKeyboardEvent<HTMLButtonElement>,
    index: number,
  ) {
    let nextIndex: number | null = null;
    if (event.key === "ArrowLeft") {
      nextIndex = (index - 1 + workspace.tabs.length) % workspace.tabs.length;
    } else if (event.key === "ArrowRight") {
      nextIndex = (index + 1) % workspace.tabs.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = workspace.tabs.length - 1;
    }
    if (nextIndex === null) return;
    event.preventDefault();
    activateTabAt(nextIndex);
  }

  function handleDisclosureKeyDown(
    event: ReactKeyboardEvent<HTMLDetailsElement>,
  ) {
    if (
      event.key !== "Escape" ||
      !event.currentTarget.open ||
      isImeComposing(event.nativeEvent)
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.open = false;
    event.currentTarget.querySelector("summary")?.focus();
  }

  function handleTopMenuToggle(event: SyntheticEvent<HTMLDetailsElement>) {
    if (!event.currentTarget.open) return;
    const current = event.currentTarget;
    if (current.classList.contains("export-menu")) void loadDocxReference();
    if (current.classList.contains("file-menu")) refreshRecentDocuments();
    document
      .querySelectorAll<HTMLDetailsElement>(".titlebar-actions > details[open]")
      .forEach((menu) => {
        if (menu !== current) menu.open = false;
      });
  }

  function openRenameDocument(documentId = activeDocumentId) {
    const tab = workspaceRef.current.tabs.find(({ id }) => id === documentId);
    if (
      !documentAdapter ||
      busy ||
      !recoveryReady ||
      tab === undefined ||
      tab.session.readOnly ||
      tab.session.path === null ||
      tab.session.diskFingerprint === null
    )
      return;
    setRenameDocumentError(null);
    setTabMenu(null);
    dispatchWorkspace({ type: "activate", id: documentId });
    setRenameDocumentTarget({
      documentId,
      path: tab.session.path,
    });
  }

  const closeTabMenu = useCallback((restoreFocus = true) => {
    setTabMenu((current) => {
      if (current !== null && restoreFocus)
        window.requestAnimationFrame(() => {
          const index = workspaceRef.current.tabs.findIndex(
            ({ id }) => id === current.documentId,
          );
          document.getElementById(`workspace-tab-${index}`)?.focus();
        });
      return null;
    });
  }, []);

  async function runDocumentPathAction(
    action: "copyPath" | "reveal",
    documentId = activeDocumentId,
  ) {
    const tab = workspaceRef.current.tabs.find(({ id }) => id === documentId);
    if (
      !documentAdapter ||
      busy ||
      !recoveryReady ||
      tab?.session.path == null ||
      tab.session.diskFingerprint === null
    )
      return;
    try {
      if (action === "copyPath") {
        const path = displayLocalPath(tab.session.path);
        await navigator.clipboard.writeText(path);
        setNotice("已复制文件路径");
      } else {
        await documentAdapter.revealDocument(tab.session.path);
        setNotice("已在文件夹中显示文件");
      }
    } catch (error) {
      setNotice(
        `${action === "copyPath" ? "复制路径" : "显示文件位置"}失败：${getErrorMessage(error)}`,
      );
    }
  }

  function handleTabMenuAction(action: DocumentTabAction) {
    if (tabMenu === null) return;
    const id = tabMenu.documentId;
    if (action === "rename") openRenameDocument(id);
    else if (action === "revealInWorkspace") {
      closeTabMenu(false);
      locateWorkspaceEntry(tabMenuWorkspaceEntry);
    } else {
      closeTabMenu();
      void runDocumentPathAction(action, id);
    }
  }

  function clearDocumentConflict(id: string) {
    setDocumentConflicts((current) => {
      if (!(id in current)) return current;
      const next = { ...current };
      delete next[id];
      return next;
    });
  }

  async function loadConflictDisk(target: {
    documentId: string;
    path: string;
  }) {
    if (!documentAdapter) return;
    const request = ++conflictRequest.current;
    setConflictLoading(true);
    setConflictError(null);
    setConflictDisk(null);
    try {
      const opened = await documentAdapter.readAuthorizedDocument(target.path);
      const decoded = decodeDocument(opened.bytes, {
        id: target.documentId,
        path: opened.path,
        diskFingerprint: opened.diskFingerprint,
      });
      if (request === conflictRequest.current) setConflictDisk(decoded);
    } catch (error) {
      if (request === conflictRequest.current)
        setConflictError(
          `读取磁盘版本失败：${getErrorMessage(error)}。当前编辑仍保留，可另存副本。`,
        );
    } finally {
      if (request === conflictRequest.current) setConflictLoading(false);
    }
  }

  function openDocumentConflict(documentId = activeDocumentId) {
    const tab = workspaceRef.current.tabs.find(({ id }) => id === documentId);
    if (
      !documentAdapter ||
      tab?.session.path == null ||
      tab.session.diskFingerprint === null
    )
      return;
    const target = { documentId, path: tab.session.path };
    autoSavePausedDocuments.current.add(documentId);
    setConflictTarget(target);
    dispatchWorkspace({ type: "activate", id: documentId });
    void loadConflictDisk(target);
  }

  function closeDocumentConflict() {
    conflictRequest.current += 1;
    setConflictTarget(null);
    setConflictDisk(null);
    setConflictError(null);
    window.requestAnimationFrame(() => editor.current?.focus());
  }

  function applyConflictHunk(hunk: DocumentDiffHunk, expectedCurrent: string) {
    const sourceEditor = editor.current;
    if (
      busy ||
      conflictLoading ||
      session.readOnly ||
      !sourceEditor ||
      conflictDisk === null
    )
      return;
    const current = sourceEditor.getText();
    const fresh = compareDocumentText(current, conflictDisk.text).hunks.find(
      (candidate) =>
        candidate.from === hunk.from &&
        candidate.to === hunk.to &&
        candidate.insert === hunk.insert,
    );
    if (current !== expectedCurrent || !fresh) {
      setConflictError("当前编辑或差异已变化，请重新查看后选择片段。");
      return;
    }
    sourceEditor.applyTextChange(fresh, "input.merge");
    setConflictError(null);
  }

  async function saveMergedDocument() {
    const target = conflictTarget;
    const compared = conflictDisk;
    const tab = workspaceRef.current.tabs.find(
      ({ id }) => id === target?.documentId,
    );
    const sourceEditor =
      target === null
        ? undefined
        : editors.current.get(target.documentId)?.editor;
    if (
      !documentAdapter ||
      busy ||
      conflictLoading ||
      target === null ||
      compared === null ||
      !sourceEditor ||
      tab?.session.path !== target.path ||
      tab.session.readOnly
    )
      return;
    if (autoSaveInFlight.current) {
      setConflictError("自动保存正在完成，请稍后重试。");
      return;
    }
    const current = sourceEditor.getText();
    const diff = compareDocumentText(current, compared.text);
    if (
      compared.session.readOnly ||
      diff.simplified ||
      diff.truncated ||
      compared.session.diskFingerprint === null
    ) {
      setConflictError("磁盘版本不能安全合并，请另存副本或重新载入。");
      return;
    }
    setBusy(true);
    setConflictError(null);
    try {
      const savePoint = sourceEditor.captureSavePoint();
      const saved = await documentAdapter.saveDocument({
        path: target.path,
        bytes: encodeDocument(
          normalizeLineEndings(current, tab.session.lineEnding),
          tab.session,
        ),
        expectedFingerprint: compared.session.diskFingerprint,
      });
      dispatchWorkspace({
        type: "save",
        id: target.documentId,
        path: saved.path,
        diskFingerprint: saved.diskFingerprint,
        revision: tab.session.currentRevision,
        ...(editors.current.get(target.documentId) === undefined
          ? {}
          : {
              atSavePoint: editors.current
                .get(target.documentId)!
                .editor.recordSavePoint(savePoint),
            }),
      });
      autoSavePausedDocuments.current.delete(target.documentId);
      clearDocumentConflict(target.documentId);
      closeDocumentConflict();
      setNotice("已安全保存合并结果；正文修改仍可撤销。");
    } catch (error) {
      setConflictError(
        error instanceof DocumentConflictError
          ? "磁盘内容在比较后再次变化，未覆盖文件。请刷新磁盘内容后重新检查；当前编辑仍保留。"
          : `保存合并结果失败：${getErrorMessage(error)}。当前编辑仍保留。`,
      );
    } finally {
      setBusy(false);
    }
  }

  async function reloadConflictedDocument() {
    const target = conflictTarget;
    if (!documentAdapter || busy || target === null) return;
    if (autoSaveInFlight.current) {
      setConflictError("自动保存正在完成，请稍后重试。");
      return;
    }
    const tab = workspaceRef.current.tabs.find(
      ({ id }) => id === target.documentId,
    );
    if (tab?.session.path !== target.path) return;
    setBusy(true);
    setConflictError(null);
    try {
      if (
        isDirty(tab.session) &&
        !(await confirmAction(
          `重新载入“${getDocumentName(target.path)}”将放弃当前未保存编辑并清空撤销记录。确定继续吗？`,
        ))
      )
        return;
      const current = workspaceRef.current.tabs.find(
        ({ id }) => id === target.documentId,
      );
      if (
        current?.session.path !== target.path ||
        current.session.currentRevision !== tab.session.currentRevision
      )
        throw new Error("当前编辑已变化，请重新检查后处理");
      // Read again after confirmation; the compared version may be stale.
      const opened = await documentAdapter.readAuthorizedDocument(target.path);
      const decoded = decodeDocument(opened.bytes, {
        id: target.documentId,
        path: opened.path,
        diskFingerprint: opened.diskFingerprint,
      });
      const previous = editors.current.get(target.documentId);
      const selection = previous?.editor.getSelection();
      const scroll = previous?.editor.getScrollAnchor();
      if (selection && scroll)
        pendingPositions.current.set(target.documentId, {
          ...selection,
          scrollLine: scroll.line,
          scrollFraction: scroll.fraction,
        });
      pendingTexts.current.set(target.documentId, decoded.text);
      previous?.editor.destroy();
      previous?.host.remove();
      editors.current.delete(target.documentId);
      editor.current = null;
      dispatchWorkspace({
        type: "reload",
        id: target.documentId,
        session: decoded.session,
      });
      setEditorGeneration((generation) => generation + 1);
      autoSavePausedDocuments.current.delete(target.documentId);
      clearDocumentConflict(target.documentId);
      closeDocumentConflict();
      setNotice(
        decoded.session.readOnly
          ? "已载入磁盘版本；文件编码或换行不支持安全回写，已切换为只读。"
          : "已重新载入磁盘版本",
      );
    } catch (error) {
      setConflictError(
        `重新载入失败：${getErrorMessage(error)}。当前编辑仍保留。`,
      );
    } finally {
      setBusy(false);
    }
  }

  function openLinkSyncContext(): OpenLinkSyncContext {
    if (!documentAdapter) throw new Error("文档适配器不可用");
    return {
      adapter: documentAdapter,
      getTabs: () => workspaceRef.current.tabs,
      editors: editors.current,
      pendingTexts: pendingTexts.current,
      onPendingEdit: (id, text) =>
        dispatchWorkspace({ type: "edit", id, text }),
      onSynchronized: (id, update) => {
        const sourceEditor = editors.current.get(id)?.editor;
        if (sourceEditor)
          sourceEditor.recordSavePoint(sourceEditor.captureSavePoint());
        dispatchWorkspace({
          type: "syncedLinks",
          id,
          path: update.path,
          diskFingerprint: update.diskFingerprint,
        });
        clearDocumentConflict(id);
        autoSavePausedDocuments.current.delete(id);
      },
    };
  }

  async function renameCurrentDocument(newName: string) {
    const target = renameDocumentTarget;
    const tab = getActiveWorkspaceTab(workspaceRef.current);
    if (
      !documentAdapter ||
      busy ||
      target === null ||
      target.documentId !== tab.id ||
      target.path !== tab.session.path ||
      tab.session.readOnly ||
      tab.session.diskFingerprint === null
    )
      return;
    if (autoSaveInFlight.current) {
      setRenameDocumentError("自动保存正在完成，请稍后再重命名。");
      return;
    }
    setBusy(true);
    setRenameDocumentError(null);
    let linkSync: OpenLinkSync | null = null;
    let renamedSuccessfully = false;
    try {
      const folder = folderWorkspaceRef.current;
      const original = target.path;
      const normalizedPath = original.replaceAll("\\", "/");
      const rootPrefix =
        folder === null
          ? ""
          : `${folder.root.replaceAll("\\", "/").replace(/\/+$/u, "")}/`;
      const windowsPath = /^(?:[a-z]:[\\/]|\\\\)/iu.test(original);
      const inWorkspace =
        folder !== null &&
        (windowsPath
          ? normalizedPath
              .toLocaleLowerCase()
              .startsWith(rootPrefix.toLocaleLowerCase())
          : normalizedPath.startsWith(rootPrefix));
      const caseOnlyRename =
        windowsPath &&
        getDocumentName(original).toLocaleLowerCase() ===
          newName.toLocaleLowerCase();
      let expectedLinkPreview: WorkspaceDocumentMovePreview | undefined;
      let affectedTabs: typeof workspaceRef.current.tabs = [];
      if (inWorkspace && !caseOnlyRename) {
        const relativePath = normalizedPath.slice(rootPrefix.length);
        const destinationPath = `${relativePath.slice(0, relativePath.lastIndexOf("/") + 1)}${newName}`;
        expectedLinkPreview =
          await documentAdapter.previewWorkspaceDocumentMove(
            folder.root,
            relativePath,
            destinationPath,
          );
        if (expectedLinkPreview.truncated)
          throw new Error("链接检查达到安全上限，未重命名文件。");
        affectedTabs = workspaceRef.current.tabs.filter(
          ({ session: current }) =>
            current.path !== null &&
            expectedLinkPreview!.updates.some((update) =>
              pathIsWithinWorkspaceEntry(
                current.path!,
                folder.root,
                update.documentRelativePath,
              ),
            ),
        );
        const unsafeTab = affectedTabs.find(
          ({ session: current }) =>
            isDirty(current) ||
            current.readOnly ||
            current.diskFingerprint === null,
        );
        if (unsafeTab !== undefined)
          throw new Error(
            `需要更新链接的文档“${getDocumentName(unsafeTab.session.path)}”有未保存编辑或为只读；请先保存并解决只读状态后重试。`,
          );
        if (
          expectedLinkPreview.updates.length > 0 &&
          !(await confirmAction(
            `重命名将更新 ${new Set(expectedLinkPreview.updates.map((update) => update.documentRelativePath)).size} 个文档中的 ${expectedLinkPreview.updates.length} 个链接：\n\n${expectedLinkPreview.updates
              .slice(0, 5)
              .map(
                (update) =>
                  `${update.documentRelativePath}：${update.fromTarget} → ${update.toTarget}`,
              )
              .join("\n")}\n\n确定重命名并更新链接吗？`,
          ))
        )
          return;
      }
      linkSync = await prepareOpenLinkSync(openLinkSyncContext(), affectedTabs);
      const renamed = await documentAdapter.renameDocument({
        path: original,
        newName,
        expectedFingerprint: tab.session.diskFingerprint,
        openDocumentFingerprints: linkSync.fingerprints,
        ...(expectedLinkPreview === undefined
          ? {}
          : { workspaceRoot: folder!.root, expectedLinkPreview }),
      });
      linkSync.apply(renamed.openUpdates);
      // Relocation retains dirty revisions, editor history, selection and text.
      dispatchWorkspace({
        type: "relocate",
        relocations: [{ fromPath: original, toPath: renamed.path }],
      });
      setRenameDocumentTarget(null);
      renamedSuccessfully = true;
      refreshRecentDocuments();
      setNotice(
        `已重命名为“${newName}”${expectedLinkPreview?.updates.length ? `，并更新 ${expectedLinkPreview.updates.length} 个文档链接` : ""}。`,
      );
      if (inWorkspace && folder !== null) {
        try {
          setFolderWorkspace(
            await documentAdapter.refreshWorkspace(folder.root),
          );
        } catch (problem) {
          setNotice(
            `已重命名为“${newName}”，但刷新文件列表失败：${getErrorMessage(problem)}`,
          );
        }
      }
    } catch (problem) {
      setRenameDocumentError(getErrorMessage(problem));
    } finally {
      linkSync?.unlock();
      setBusy(false);
      if (renamedSuccessfully)
        window.requestAnimationFrame(() => editor.current?.focus());
    }
  }

  async function saveDocument(
    saveAs = false,
    protectedPath?: string,
  ): Promise<boolean> {
    const sourceEditor = editor.current;
    if (!documentAdapter || !sourceEditor || busy || session.readOnly)
      return false;
    if (autoSaveInFlight.current) {
      setNotice("自动保存正在完成，请稍后再手动保存。");
      return false;
    }

    const documentId = activeDocumentId;
    const revisionBeingSaved = session.currentRevision;
    setBusy(true);
    setNotice(null);
    try {
      const savePoint = sourceEditor.captureSavePoint();
      const bytes = encodeDocument(
        normalizeLineEndings(sourceEditor.getText(), session.lineEnding),
        session,
      );
      const saved =
        !saveAs && session.path !== null && session.diskFingerprint !== null
          ? await documentAdapter.saveDocument({
              path: session.path,
              bytes,
              expectedFingerprint: session.diskFingerprint,
            })
          : await documentAdapter.saveDocumentAs({
              bytes,
              suggestedName:
                session.path === null
                  ? "未命名.md"
                  : getDocumentName(session.path),
              ...((protectedPath ?? documentConflicts[documentId]?.path) ===
              undefined
                ? {}
                : {
                    protectedPath:
                      protectedPath ?? documentConflicts[documentId]!.path,
                  }),
            });

      if (saved === null) return false;
      dispatchWorkspace({
        type: "save",
        id: documentId,
        path: saved.path,
        diskFingerprint: saved.diskFingerprint,
        revision: revisionBeingSaved,
        ...(editors.current.get(documentId) === undefined
          ? {}
          : {
              atSavePoint: editors.current
                .get(documentId)!
                .editor.recordSavePoint(savePoint),
            }),
      });
      autoSavePausedDocuments.current.delete(documentId);
      clearDocumentConflict(documentId);
      let authorizationWarning: string | null = null;
      if (session.path !== null && session.path !== saved.path) {
        try {
          await documentAdapter.releaseDocumentAuthorization(session.path);
        } catch (error) {
          authorizationWarning = `已保存，但释放旧文件授权失败：${getErrorMessage(error)}`;
        }
      }
      void documentAdapter
        .listRecentDocuments()
        .then(setRecentDocuments)
        .catch((error: unknown) => {
          setNotice(`刷新最近文件失败：${getErrorMessage(error)}`);
        });
      setNotice(
        authorizationWarning ?? {
          documentId,
          revision:
            workspaceRef.current.tabs.find(({ id }) => id === documentId)
              ?.session.currentRevision ?? revisionBeingSaved,
          path: saved.path,
          diskFingerprint: saved.diskFingerprint,
        },
      );
      return true;
    } catch (error) {
      setNotice(`保存失败：${getErrorMessage(error)}`);
      if (error instanceof DocumentConflictError && session.path !== null) {
        autoSavePausedDocuments.current.add(documentId);
        setDocumentConflicts((conflicts) => ({
          ...conflicts,
          [documentId]: { path: session.path!, message: error.message },
        }));
        openDocumentConflict(documentId);
      }
      if (protectedPath !== undefined)
        setConflictError(
          `另存副本失败：${getErrorMessage(error)}。当前编辑仍保留。`,
        );
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function createCurrentExport(
    style: HtmlExportStyle = "styled",
    preview = false,
    docxPage?: { readonly widthPoints: number; readonly heightPoints: number },
    paginate = true,
  ): Promise<{
    html: string;
    suggestedName: string;
    metadata?: ExportDocumentMetadata;
    warnings: readonly string[];
  }> {
    const sourceEditor = editor.current;
    if (sourceEditor === null) throw new Error("编辑器尚未就绪");
    const title = getDocumentName(session.path);
    const source = sourceEditor.getText();
    let continuationFallbacks = 0;
    const margins = { normal: 20, narrow: 10, wide: 30 };
    const dimensions =
      settings.printLayout.pageSize === "A4" ? [210, 297] : [215.9, 279.4];
    const landscape = settings.printLayout.orientation === "landscape";
    const contentWidth =
      ((dimensions[landscape ? 1 : 0]! -
        2 * margins[settings.printLayout.margin]) *
        72) /
      25.4;
    const contentHeight =
      ((dimensions[landscape ? 0 : 1]! -
        2 * margins[settings.printLayout.margin]) *
        72) /
        25.4 -
      30;
    const continuationPage =
      settings.paginateFlowcharts &&
      paginate &&
      !preview &&
      (style === "styled" || docxPage)
        ? docxPage
          ? {
              ...docxPage,
              firstPartHeightPoints: Math.min(100, docxPage.heightPoints),
            }
          : {
              widthPoints: contentWidth,
              heightPoints: contentHeight,
              firstPartHeightPoints: landscape
                ? Math.min(100, contentHeight)
                : contentHeight / 2,
            }
        : undefined;
    const readInformation = readDocumentInformation(source);
    const information =
      readInformation.status === "ready"
        ? readInformation.information
        : undefined;
    const createHtml = (body: string) =>
      createSafeHtmlDocument({
        body,
        information,
        documentThemeCss:
          style === "styled" ? activeDocumentTheme?.css : undefined,
        printLayout: settings.printLayout,
        style,
        theme: exportTheme,
        title,
        trustedDocumentCss:
          style === "styled" ? activeTrustedDocumentCss?.css : undefined,
      });
    let body = renderMarkdownToSafeHtml(
      source,
      window,
      writingMarkdownProfile(settings.scriptDelimiters),
      preview,
      {
        preserveSoftLineBreaks: settings.preserveSoftLineBreaks,
        preserveConsecutiveSpaces: settings.preserveConsecutiveSpaces,
      },
    );
    const resolveMath = async (source: string, displayMode: boolean) => {
      const { renderKatexMathMl } = await import("@mdeditor/renderers/katex");
      return renderKatexMathMl(source, displayMode);
    };
    const resolveExportImage = async (source: string) => {
      if (!isRelativeLocalImageSource(source)) return null;
      return resolveWorkspaceImage(activeDocumentId, source);
    };
    if (preview) {
      body = await resolveSafeHtmlResources(body, {
        math: resolveMath,
        mermaid: async (source) => {
          const { renderMermaidExport } =
            await import("@mdeditor/renderers/mermaid");
          return (await renderMermaidExport(source)).dataUrl;
        },
        image: resolveExportImage,
      });
    } else {
      body = await resolveSafeHtmlMathExpressions(body, resolveMath);
      const measurePrint =
        continuationPage !== undefined && docxPage === undefined;
      if (measurePrint)
        body = await resolveSafeHtmlImageSources(body, resolveExportImage);
      const probe = measurePrint
        ? await createPrintLayoutProbe(
            createHtml(""),
            dimensions[landscape ? 1 : 0]!,
            dimensions[landscape ? 0 : 1]!,
            margins[settings.printLayout.margin],
          )
        : null;
      try {
        body = await resolveSafeHtmlMermaidDiagrams(
          body,
          async (source, canPaginate, precedingHtml) => {
            const { renderMermaidExport } =
              await import("@mdeditor/renderers/mermaid");
            let diagramPage = continuationPage;
            if (
              diagramPage &&
              canPaginate !== false &&
              probe &&
              precedingHtml
            ) {
              const available = await probe.measureRemainder(precedingHtml);
              if (available !== null)
                diagramPage = {
                  ...diagramPage,
                  firstPartHeightPoints: Math.min(
                    available,
                    diagramPage.heightPoints,
                  ),
                };
            }
            const rendered = await renderMermaidExport(
              source,
              canPaginate === false ? undefined : diagramPage,
            );
            if (
              continuationPage &&
              (rendered.fallback || canPaginate === false)
            )
              continuationFallbacks++;
            return continuationPage && canPaginate !== false
              ? rendered
              : rendered.dataUrl;
          },
        );
      } finally {
        probe?.dispose();
      }
      body = await resolveSafeHtmlImageSources(
        body,
        measurePrint ? () => Promise.resolve(null) : resolveExportImage,
      );
    }
    return {
      warnings: continuationFallbacks
        ? [
            `${continuationFallbacks} 张图表保留整图缩放；当前页面不足以清晰续接，或位于表格、脚注等受限区域`,
          ]
        : [],
      metadata: information
        ? {
            title: information.title,
            authors: information.authors,
            subject: information.subject,
            description: information.description,
            keywords: information.keywords,
          }
        : undefined,
      html: createHtml(body),
      suggestedName: createHtmlExportName(title, style),
    };
  }

  useEffect(() => {
    activateMarkdownLinkRef.current = activateMarkdownLink;
    resolveWorkspaceImageRef.current = resolveWorkspaceImage;
    importWorkspaceImageFilesRef.current = importWorkspaceImageFiles;
    importNativeDroppedImageRef.current = importNativeDroppedImage;
    addCustomWordRef.current = addCustomWord;
    splitExportRef.current = async () =>
      (await createCurrentExport("styled", true)).html;
  });

  useEffect(() => {
    if (viewLayout !== "split" || !recoveryReady) return;
    let cancelled = false;
    const previewIdentity = {
      documentId: activeDocumentId,
      revision: session.currentRevision,
    };
    const timer = window.setTimeout(() => {
      void splitExportRef
        .current()
        .then((html) => {
          if (!cancelled) {
            setSplitPreviewHtml(html);
            setSplitPreviewIdentity(previewIdentity);
            setSplitPreviewError(null);
          }
        })
        .catch((error: unknown) => {
          if (!cancelled) {
            setSplitPreviewHtml("");
            setSplitPreviewError(getErrorMessage(error));
          }
        });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    activeDocumentId,
    activeDocumentTheme?.css,
    activeTrustedDocumentCss?.css,
    dirtyTabSignature,
    exportTheme,
    recoveryReady,
    settings.printLayout,
    settings.preserveSoftLineBreaks,
    settings.preserveConsecutiveSpaces,
    settings.scriptDelimiters,
    settings.theme,
    viewLayout,
    session.currentRevision,
  ]);

  async function exportHtml(style: HtmlExportStyle) {
    if (busy || !recoveryReady) return;
    setBusy(true);
    setNotice(null);
    try {
      const exported = await createCurrentExport(style);
      if (documentAdapter === undefined) {
        downloadHtml(exported.html, exported.suggestedName);
        setNotice(
          `HTML 导出已下载${exported.warnings.length ? `。提示：${exported.warnings.join("；")}` : ""}`,
        );
      } else {
        const path = await documentAdapter.exportHtml({
          bytes: new TextEncoder().encode(exported.html),
          suggestedName: exported.suggestedName,
        });
        if (path !== null)
          setNotice(
            `HTML 已导出：${path}${exported.warnings.length ? `。提示：${exported.warnings.join("；")}` : ""}`,
          );
      }
    } catch (error) {
      setNotice(`HTML 导出失败：${getErrorMessage(error)}`);
    } finally {
      setBusy(false);
    }
  }

  async function exportImage() {
    if (busy || !recoveryReady) return;
    setBusy(true);
    setNotice(null);
    try {
      const exported = await createCurrentExport(
        "styled",
        false,
        undefined,
        false,
      );
      const bytes = await renderSafeHtmlToPng(
        exported.html,
        settings.imageExportScale,
      );
      const suggestedName = createImageExportName(
        getDocumentName(session.path),
      );
      if (documentAdapter === undefined) {
        downloadPng(bytes, suggestedName);
        setNotice("PNG 图片已下载");
      } else {
        const path = await documentAdapter.exportImage({
          bytes,
          suggestedName,
        });
        if (path !== null) setNotice(`PNG 已导出：${path}`);
      }
    } catch (error) {
      setNotice(`PNG 导出失败：${getErrorMessage(error)}`);
    } finally {
      setBusy(false);
    }
  }

  async function loadDocxReference() {
    if (!documentAdapter || docxReferenceLoading || busy) return;
    setDocxReferenceLoading(true);
    try {
      setDocxReference(await documentAdapter.getDocxReferenceTemplate());
      setDocxReferenceError(null);
    } catch (error) {
      setDocxReferenceError(getErrorMessage(error));
    } finally {
      setDocxReferenceLoading(false);
    }
  }

  async function importDocxReference(file: File) {
    if (!documentAdapter || busy || docxReferenceLoading || !recoveryReady)
      return;
    setBusy(true);
    try {
      if (file.size > 16 * 1024 * 1024) throw new Error("DOCX 模板最多 16 MiB");
      const template = await documentAdapter.importDocxReferenceTemplate({
        fileName: file.name,
        bytes: new Uint8Array(await file.arrayBuffer()),
      });
      setDocxReference(template);
      setDocxReferenceError(null);
      setNotice(`已选择 DOCX 模板：${template.name}`);
    } catch (error) {
      setNotice(`DOCX 模板选择失败：${getErrorMessage(error)}`);
    } finally {
      setBusy(false);
    }
  }

  async function clearDocxReference() {
    if (!documentAdapter || busy || docxReferenceLoading || !recoveryReady)
      return;
    setBusy(true);
    try {
      await documentAdapter.clearDocxReferenceTemplate();
      setDocxReference(null);
      setDocxReferenceError(null);
      setNotice("DOCX 已恢复默认样式");
    } catch (error) {
      setNotice(`DOCX 模板移除失败：${getErrorMessage(error)}`);
    } finally {
      setBusy(false);
    }
  }

  async function exportDocx() {
    if (busy || !recoveryReady || documentAdapter === undefined) return;
    setBusy(true);
    setNotice(null);
    try {
      // Shortcuts can run before the export menu opens; always use the current persisted reference.
      const reference = await documentAdapter.getDocxReferenceTemplate();
      setDocxReference(reference);
      setDocxReferenceError(null);
      const status = await documentAdapter.getPandocStatus();
      setPandocStatus(status);
      if (!status.available) {
        setNotice("未检测到 Pandoc；安装后重启 MDEditor 再导出 DOCX。");
        return;
      }
      let pageBounds:
        | { readonly widthPoints: number; readonly heightPoints: number }
        | undefined;
      if (settings.paginateFlowcharts) {
        if (!documentAdapter.getDocxExportPageBounds)
          throw new Error("当前桌面环境不支持读取流程图分页所需的模板尺寸");
        pageBounds = await documentAdapter.getDocxExportPageBounds(
          reference?.id ?? null,
        );
      }
      const exported = await createCurrentExport("unstyled", false, pageBounds);
      const result = await documentAdapter.exportDocx({
        bytes: prepareSafeHtmlForDocx(exported.html),
        suggestedName: createDocxExportName(getDocumentName(session.path)),
        referenceTemplateId: reference?.id ?? null,
        ...(exported.metadata ? { metadata: exported.metadata } : {}),
      });
      if (result !== null)
        setNotice(
          `DOCX 已导出：${result.path}${result.warnings.length + exported.warnings.length > 0 ? `。提示：${[...result.warnings, ...exported.warnings].join("；")}` : ""}`,
        );
    } catch (error) {
      setNotice(`DOCX 导出失败：${getErrorMessage(error)}`);
    } finally {
      setBusy(false);
    }
  }

  async function exportPdf() {
    if (busy || !recoveryReady || documentAdapter?.exportPdf === undefined)
      return;
    setBusy(true);
    setNotice(null);
    try {
      const exported = await createCurrentExport();
      const path = await documentAdapter.exportPdf({
        bytes: new TextEncoder().encode(exported.html),
        suggestedName: exported.suggestedName.replace(/\.html$/iu, ".pdf"),
        ...(exported.metadata ? { metadata: exported.metadata } : {}),
      });
      if (path !== null)
        setNotice(
          `PDF 已导出：${path}${exported.warnings.length ? `。提示：${exported.warnings.join("；")}` : ""}`,
        );
    } catch (error) {
      setNotice(`PDF 导出失败：${getErrorMessage(error)}`);
    } finally {
      setBusy(false);
    }
  }

  async function printDocument() {
    if (busy || !recoveryReady) return;
    setBusy(true);
    setNotice(null);
    try {
      const exported = await createCurrentExport();
      await printSafeHtml(exported.html);
      setNotice(
        `已打开系统打印，可选择另存为 PDF${exported.warnings.length ? `。提示：${exported.warnings.join("；")}` : ""}`,
      );
    } catch (error) {
      setNotice(`打印失败：${getErrorMessage(error)}`);
    } finally {
      setBusy(false);
    }
  }

  function requestWritingInsertion(
    kind: NonNullable<typeof writingInsertion>["kind"],
    subject: {
      readonly codeFence?: CodeFenceRange;
      readonly link?: MarkdownLinkTarget;
      readonly footnoteReference?: boolean;
    } = {},
  ) {
    const current = editor.current;
    if (!current || !recoveryReady || busy || session.readOnly) return;
    if (
      (kind === "link" ||
        kind === "alert" ||
        kind === "diagramEdit" ||
        kind === "formulaEdit" ||
        kind === "footnote" ||
        kind === "textSnippets" ||
        kind === "writingSymbols") &&
      current.isComposing()
    )
      return;
    const link =
      kind === "link" ? (subject.link ?? current.getLinkTarget()) : null;
    const initiallyReuseFootnote =
      kind === "footnote" && Boolean(subject.footnoteReference);
    const footnote =
      kind === "footnote"
        ? current.getFootnoteTarget(
            initiallyReuseFootnote ? "reference" : "default",
          )
        : null;
    const alert = kind === "alert" ? current.getAlertTarget() : null;
    const diagramEdit =
      kind === "diagramEdit" ? current.getDiagramEditTarget() : null;
    if (kind === "diagramEdit" && !diagramEdit) {
      setNotice("请将光标放到已闭合的 Mermaid 图表中。");
      return;
    }
    const formulaEdit =
      kind === "formulaEdit" ? current.getFormulaEditTarget() : null;
    if (kind === "formulaEdit" && !formulaEdit) {
      setNotice("请将光标放到完整的 LaTeX 公式中。");
      return;
    }
    const tableResize =
      kind === "tableResize" ? current.getTableResizeTarget() : null;
    const codeLanguage =
      kind === "codeLanguage"
        ? current.getCodeFenceInfoTarget(subject.codeFence)
        : null;
    if (kind === "codeLanguage" && codeLanguage === null) {
      setNotice("请先将光标放入围栏代码块，再设置代码语言。");
      return;
    }
    if (kind === "tableResize" && tableResize === null) {
      setNotice("请先将光标放入当前表格单元格，再调整行列尺寸。");
      return;
    }
    if (kind === "footnote" && !footnote) {
      setNotice(
        "请在已启用脚注的正文或表格单元格中插入，或将光标置于已有脚注引用、定义中。",
      );
      return;
    }
    if (initiallyReuseFootnote && !footnote?.reusableDefinitions.length) {
      setNotice("当前文档还没有可引用的脚注。请先插入一条脚注。");
      return;
    }
    if (kind === "alert" && !alert) {
      setNotice(
        "请在启用提示块的文档中选中正文，或将光标放到普通段落或单个提示块内。",
      );
      return;
    }
    if (kind === "link" && link === null) {
      setNotice(
        "请在正文或表格单元格中选择一段链接文字，或将光标置于已有链接中。",
      );
      return;
    }
    const clipboardLinkAddress =
      link && !link.existing && !link.source
        ? readLinkAddressFromClipboard(
            navigator,
            documentAdapter !== undefined,
            (address) => isWorkspaceLinkAddress(activeDocumentId, address),
          )
        : undefined;
    setWritingInsertion({
      documentId: activeDocumentId,
      editor: current,
      text: current.getText(),
      selection: current.getSelection(),
      link,
      clipboardLinkAddress,
      footnote,
      initiallyReuseFootnote,
      alert,
      diagramEdit,
      formulaEdit,
      tableResize,
      codeLanguage,
      information:
        kind === "documentInfo" ? current.getDocumentInformationTarget() : null,
      kind,
    });
  }
  tableResizeRequestRef.current = (documentId, owner) => {
    if (
      workspaceRef.current.activeId === documentId &&
      owner === editor.current
    )
      requestWritingInsertion("tableResize");
  };
  codeLanguageRequestRef.current = (documentId, owner, range) => {
    if (
      workspaceRef.current.activeId === documentId &&
      owner === editor.current
    )
      requestWritingInsertion("codeLanguage", { codeFence: range });
  };
  editLinkRequestRef.current = (documentId, owner, target) => {
    if (
      workspaceRef.current.activeId === documentId &&
      owner === editor.current &&
      !busyRef.current &&
      !document.querySelector("dialog[open]")
    )
      requestWritingInsertion("link", { link: target });
  };

  function applyTableEdit(command: TableEditCommand, label: string) {
    if (editUnavailable || workspaceRef.current.activeId !== activeDocumentId)
      return;
    const applied = editor.current?.editTable(command) ?? false;
    setNotice(
      applied ? `已${label}` : "请先将光标置于可执行该操作的表格单元格",
    );
  }

  function applyWritingFormat(command: WritingFormatCommand) {
    if (command === "footnoteNavigate") {
      if (!recoveryReady || busy) return;
      if (!editor.current?.navigateFootnote())
        setNotice(
          "请将光标置于已有脚注引用或定义中；跳转需要配对的引用与定义。",
        );
      return;
    }
    if (
      command === "link" ||
      command === "table" ||
      command === "diagram" ||
      command === "alert" ||
      command === "footnote" ||
      command === "documentInfo" ||
      command === "textSnippets" ||
      command === "writingSymbols"
    )
      requestWritingInsertion(command);
    else if (command === "image") {
      const target = editor.current?.getImageTarget();
      if (target) setImageOperations({ documentId: activeDocumentId, target });
      else if (documentAdapter) void importFolderImage();
      else editor.current?.format(command);
    } else editor.current?.format(command);
  }

  function updateTextSnippets(
    previous: TextSnippet | null,
    draft: Pick<TextSnippet, "name" | "text"> | null,
  ): TextSnippet | null | string {
    try {
      const storage = window.localStorage;
      const latest = parseTextSnippets(storage.getItem(textSnippetsStorageKey));
      const result = changeTextSnippets(latest, previous, draft);
      if (typeof result === "string") {
        setTextSnippets(latest);
        return result;
      }
      storage.setItem(textSnippetsStorageKey, JSON.stringify(result.items));
      setTextSnippets(result.items);
      return result.saved;
    } catch {
      return "无法写入片段库，请检查应用存储空间。";
    }
  }

  function insertWritingText(
    text: string,
    subject: "片段" | "符号",
    destination?: NonNullable<typeof writingInsertion>,
  ): string | null {
    const current = editor.current;
    if (
      !current ||
      editUnavailable ||
      (standby && subject === "片段") ||
      workspaceRef.current.activeId !== activeDocumentId
    )
      return "请先打开可编辑的文档。";
    if (current.isComposing()) return `请先完成当前输入，再插入${subject}。`;
    if (destination) {
      if (
        destination.editor !== current ||
        destination.text !== current.getText()
      )
        return "文档已变化，请关闭后重新选择插入位置。";
      const selection = current.getSelection();
      if (
        selection.anchor !== destination.selection.anchor ||
        selection.head !== destination.selection.head
      )
        current.restoreSelection(destination.selection);
    }
    contextSelectionIntent.current++;
    if (pendingLayoutAnchor.current?.editor === current)
      pendingLayoutAnchor.current = null;
    readyPositionReveal.current = null;
    pendingReveal.current = null;
    headingNavigationRequest.current++;
    return current.insertMarkdownText(text)
      ? null
      : `无法在当前位置插入${subject}。`;
  }

  function autoIndentCodeBlock(code?: SourceSelectionMenuRequest["code"]) {
    const owner = editor.current;
    if (
      !owner ||
      busyRef.current ||
      !recoveryReady ||
      session.readOnly ||
      owner.isComposing()
    )
      return;
    const result = owner.autoIndentCodeBlock(code);
    const messages = {
      applied: "已整理代码缩进。",
      unchanged: "代码缩进已符合当前规则。",
      unsupported: "请将光标放在支持自动缩进的围栏代码块内。",
      unavailable: "无法安全整理此代码块的缩进，原文已保留。",
      selection: "请将要整理的选区限制在同一个代码块内。",
    };
    setNotice(messages[result]);
  }

  async function copyWritingContent(
    format: ClipboardCopyFormat | "code",
    code?: SourceSelectionMenuRequest["code"],
  ) {
    const current = editor.current;
    const documentId = activeDocumentId;
    if (
      !current ||
      busy ||
      !recoveryReady ||
      workspaceRef.current.activeId !== documentId
    )
      return;
    const requestId = ++copyRequestId.current;
    current.focus();
    const payload =
      format === "code"
        ? current.getCodeBlockCopy(code)
        : current.getClipboardText(format);
    if (payload.status !== "ready") {
      const messages = {
        empty: "当前没有可复制的内容。",
        tooLarge: "内容过大，请缩小复制范围后重试。",
        unavailable: "内容尚未完整解析，请稍后重试复制。",
        composing: "请先完成当前输入，再复制。",
      };
      setNotice(messages[payload.status]);
      return;
    }
    try {
      await navigator.clipboard.writeText(payload.text);
      if (
        copyRequestId.current === requestId &&
        editor.current === current &&
        workspaceRef.current.activeId === documentId
      )
        setNotice(
          format === "code"
            ? "已复制代码块内容。"
            : format === "plain"
              ? "已复制为纯文本"
              : `已复制为 ${format === "markdown" ? "Markdown" : "HTML 代码"}`,
        );
    } catch {
      if (
        copyRequestId.current === requestId &&
        editor.current === current &&
        workspaceRef.current.activeId === documentId
      )
        setNotice("复制失败，请允许访问剪贴板后重试；原文与选区已保留。");
    }
  }

  async function pasteWritingPlainText() {
    const target = editors.current.get(activeDocumentId);
    if (
      !target ||
      target.editor !== editor.current ||
      editUnavailable ||
      standby ||
      target.editor.isComposing()
    )
      return;
    const intent = ++contextSelectionIntent.current;
    const stillWanted = () =>
      intent === contextSelectionIntent.current &&
      !busyRef.current &&
      !target.host.hidden &&
      target.editor === editor.current &&
      workspaceRef.current.activeId === activeDocumentId;
    if (!stillWanted()) return;
    if (pendingLayoutAnchor.current?.editor === target.editor)
      pendingLayoutAnchor.current = null;
    readyPositionReveal.current = null;
    pendingReveal.current = null;
    headingNavigationRequest.current++;
    target.editor.setMode(
      viewLayoutRef.current === "split" ? "source" : editorModeRef.current,
    );
    const result = await target.editor.pastePlainText(
      () => navigator.clipboard.readText(),
      stillWanted,
    );
    if (!stillWanted() || result === "cancelled") return;
    const messages = {
      applied: null,
      empty: "剪贴板没有纯文本。",
      failed: "无法读取剪贴板。可在编辑区按 Ctrl/⌘+Shift+V 粘贴为纯文本。",
      unavailable: "请先将光标放入要粘贴的位置。",
    };
    setNotice(messages[result]);
  }
  const pasteWritingPlainTextRef = useRef(pasteWritingPlainText);
  pasteWritingPlainTextRef.current = pasteWritingPlainText;

  const copyPlainText = useCallback(
    async (
      owner: SourceEditor,
      documentId: string,
      text: string,
      success: string,
    ) => {
      const request = ++copyRequestId.current;
      let message = success;
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        message = "无法访问剪贴板，请允许后重试。";
      }
      if (
        copyRequestId.current === request &&
        editor.current === owner &&
        workspaceRef.current.activeId === documentId
      )
        setNotice(message);
    },
    [],
  );

  async function copyWritingFormula(
    format: FormulaCopyFormat,
    pointed?: FormulaSource,
    stillWanted?: () => boolean,
  ) {
    const owner = editor.current;
    const documentId = activeDocumentId;
    if (
      !owner ||
      !recoveryReady ||
      standby ||
      busyRef.current ||
      owner.isComposing() ||
      workspaceRef.current.activeId !== documentId
    )
      return;
    const snapshot = pointed ? null : owner.getFormulaCopyTarget();
    const target = pointed ?? snapshot;
    if (!target?.source.trim()) {
      setNotice("当前没有可复制的公式内容。");
      return;
    }
    const requestId = ++copyRequestId.current;
    const isCurrent = () =>
      copyRequestId.current === requestId &&
      editor.current === owner &&
      workspaceRef.current.activeId === documentId &&
      !busyRef.current &&
      !owner.isComposing() &&
      (pointed ? (stillWanted?.() ?? true) : snapshot?.isCurrent() === true);
    let text = target.source;
    if (format === "mathml") {
      try {
        const { renderKatexMathMl } = await import("@mdeditor/renderers/katex");
        if (!isCurrent()) return;
        text = serializeSafeMathMl(renderKatexMathMl(text, target.displayMode));
      } catch {
        if (isCurrent())
          setNotice("公式无法转换为 MathML，请检查 LaTeX 源码。");
        return;
      }
    }
    if (!isCurrent()) return;
    await copyPlainText(
      owner,
      documentId,
      text,
      format === "latex" ? "已复制 LaTeX 源码。" : "已复制 MathML。",
    );
  }

  async function runDiagramImageAction(
    action: DiagramImageAction,
    pointed?: string,
    stillWanted?: () => boolean,
  ) {
    const owner = editor.current;
    const documentId = activeDocumentId;
    if (
      !owner ||
      !recoveryReady ||
      standby ||
      busyRef.current ||
      owner.isComposing() ||
      workspaceRef.current.activeId !== documentId
    )
      return;
    const snapshot =
      pointed === undefined ? owner.getDiagramImageTarget() : null;
    const source = pointed ?? snapshot?.source;
    if (!source?.trim()) {
      setNotice("当前没有可导出的 Mermaid 图表内容。");
      return;
    }
    const copying = action === "copyDiagramImage";
    const request = copying ? copyRequestId : diagramSaveRequestId;
    const requestId = ++request.current;
    const ownsRequest = () =>
      request.current === requestId &&
      editor.current === owner &&
      workspaceRef.current.activeId === documentId;
    const isCurrent = () =>
      ownsRequest() &&
      !busyRef.current &&
      !owner.isComposing() &&
      (stillWanted ?? snapshot?.isCurrent)?.() === true;
    let image: Blob;
    try {
      image = await renderMermaidToPng(source, settings.imageExportScale);
    } catch (error) {
      if (isCurrent())
        setNotice(`无法生成图表图片：${getErrorMessage(error).slice(0, 200)}`);
      return;
    }
    if (!isCurrent()) return;
    if (copying) {
      try {
        await navigator.clipboard.write([
          new ClipboardItem({ "image/png": image }),
        ]);
        if (ownsRequest()) setNotice("已复制图表图片。");
      } catch {
        if (ownsRequest())
          setNotice("无法将图表图片写入剪贴板，请允许后重试。");
      }
      return;
    }

    const bytes = new Uint8Array(await image.arrayBuffer());
    if (!isCurrent()) return;
    const name = createImageExportName(getDocumentName(session.path));
    const suggestedName = `${name.slice(0, -4)}-图表.png`;
    if (!documentAdapter) {
      downloadPng(bytes, suggestedName);
      setNotice("图表 PNG 已下载。");
      return;
    }
    busyRef.current = true;
    setBusy(true);
    try {
      const path = await documentAdapter.exportImage({ bytes, suggestedName });
      if (path !== null && ownsRequest()) setNotice(`图表 PNG 已保存：${path}`);
    } catch (error) {
      if (ownsRequest())
        setNotice(`图表 PNG 保存失败：${getErrorMessage(error)}`);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function runWritingLinkAction(
    action: WritingLinkCommand,
    destination?: string,
  ) {
    const owner = editor.current;
    const documentId = activeDocumentId;
    if (
      !owner ||
      !recoveryReady ||
      busyRef.current ||
      owner.isComposing() ||
      workspaceRef.current.activeId !== documentId
    )
      return;
    if (action === "removeLink") {
      if (!editUnavailable)
        removeWritingLink(owner, owner.getRemovableLinkTarget());
      return;
    }
    const target = destination ?? owner.getLinkDestination();
    if (target === null) {
      setNotice("请先将光标放在链接内。");
      return;
    }
    if (action === "openLink") {
      await activateMarkdownLink(documentId, target);
      return;
    }
    await copyPlainText(owner, documentId, target, "已复制链接地址。");
  }

  function removeWritingLink(
    owner: SourceEditor,
    target: MarkdownLinkTarget | null,
  ) {
    if (!target || !owner.editLink(target, target.label, target.source, true)) {
      setNotice(removeLinkUnavailableReason);
      return;
    }
    setNotice("已移除链接。");
  }

  function editCurrentWritingLink() {
    const owner = editor.current;
    if (
      !owner ||
      busyRef.current ||
      !recoveryReady ||
      session.readOnly ||
      owner.isComposing() ||
      workspaceRef.current.activeId !== activeDocumentId
    )
      return;
    const target = owner.getRemovableLinkTarget();
    if (target) requestWritingInsertion("link", { link: target });
    else {
      owner.focus();
      setNotice("请将光标放在要编辑的链接内，或选中该链接的文字。");
    }
  }

  function openCurrentImageProperties() {
    const owner = editor.current;
    if (
      !owner ||
      busyRef.current ||
      !recoveryReady ||
      owner.isComposing() ||
      workspaceRef.current.activeId !== activeDocumentId
    )
      return;
    const target = owner.getImageTarget(true);
    if (target) setImageOperations({ documentId: activeDocumentId, target });
    else {
      owner.focus();
      setNotice("请先将光标放在图片引用中，或右键点击图片预览。");
    }
  }

  function runToolbarLinkAction(
    command: WritingLinkCommand,
    control: HTMLButtonElement,
  ) {
    const owner = editor.current;
    const documentId = activeDocumentId;
    if (!owner) return;
    owner.focus();
    void runWritingLinkAction(command);
    // Some WebViews finish focusing a clicked button after its click handler.
    window.requestAnimationFrame(() => {
      if (
        editor.current === owner &&
        workspaceRef.current.activeId === documentId &&
        !busyRef.current &&
        !owner.isComposing() &&
        (document.activeElement === control ||
          (document.activeElement === document.body &&
            !control.getClientRects().length))
      )
        owner.focus();
    });
  }

  async function handleSelectionMenuAction(action: EditorSelectionAction) {
    const menu = selectionMenuRef.current;
    closeSelectionMenu(false);
    if (
      !menu ||
      !menu.isCurrent() ||
      menu.owner !== editor.current ||
      menu.documentId !== workspaceRef.current.activeId ||
      menu.owner.isComposing() ||
      busyRef.current ||
      !recoveryReady
    )
      return;
    const readOnly = session.readOnly;
    if (action === "editLink") {
      if (!readOnly && menu.editableLink)
        requestWritingInsertion("link", { link: menu.editableLink });
      return;
    }
    if (action === "removeLink") {
      if (!readOnly && menu.editableLink)
        removeWritingLink(menu.owner, menu.editableLink);
      return;
    }
    if (action === "openLink") {
      const destination = menu.linkDestination;
      if (destination === undefined) return;
      const intent = ++contextSelectionIntent.current;
      const epoch = selectionMenuEpoch.current;
      // Let the menu unmount before the editor takes focus for navigation.
      window.requestAnimationFrame(() => {
        if (
          intent !== contextSelectionIntent.current ||
          epoch !== selectionMenuEpoch.current ||
          !menu.isCurrent() ||
          editor.current !== menu.owner ||
          workspaceRef.current.activeId !== menu.documentId ||
          busyRef.current
        )
          return;
        menu.owner.focus();
        void runWritingLinkAction(action, destination);
      });
      return;
    }
    menu.owner.focus();
    if (action === "copyDiagramImage" || action === "saveDiagramPng") {
      if (menu.diagramSource !== undefined)
        await runDiagramImageAction(action, menu.diagramSource, menu.isCurrent);
      return;
    }
    if (action === "copyFormulaLatex" || action === "copyFormulaMathMl") {
      if (menu.formula)
        await copyWritingFormula(
          action === "copyFormulaLatex" ? "latex" : "mathml",
          menu.formula,
          menu.isCurrent,
        );
      return;
    }
    if (
      action === "copyCodeBlock" ||
      action === "selectCodeBody" ||
      action === "setCodeLanguage" ||
      action === "indentCodeBlock"
    ) {
      if (menu.code) {
        if (action === "copyCodeBlock")
          await copyWritingContent("code", menu.code);
        else if (action === "selectCodeBody")
          menu.owner.selectCodeBody(menu.code);
        else if (action === "indentCodeBlock") autoIndentCodeBlock(menu.code);
        else if (!readOnly && menu.code.fenced)
          requestWritingInsertion("codeLanguage", { codeFence: menu.code });
      }
      return;
    }
    if (action === "copyLink") {
      if (menu.linkDestination !== undefined)
        await runWritingLinkAction(action, menu.linkDestination);
      return;
    }
    if (action === "markdown" || action === "html" || action === "plain") {
      await copyWritingContent(action);
      return;
    }
    if (action === "clearTableSelection") {
      if (!readOnly && menu.table?.clearSelection?.()) setNotice(null);
      return;
    }
    if (action === "selectTableRow" || action === "selectTableColumn") {
      menu.table?.selectAxis?.(action === "selectTableRow" ? "row" : "column");
      return;
    }
    if (action === "pastePlain" && !menu.table?.clearSelection) {
      if (!readOnly) await pasteWritingPlainText();
      return;
    }
    if (action === "duplicateBlock") {
      if (!readOnly) runEditorRangeCommand("duplicateBlock");
      return;
    }
    if (
      action !== "copy" &&
      action !== "cut" &&
      action !== "paste" &&
      action !== "pastePlain"
    ) {
      if (!readOnly) applyWritingFormat(action);
      return;
    }
    await runWritingClipboardAction(action, menu);
  }

  async function runWritingClipboardAction(
    action: WritingClipboardAction | "pastePlain",
    menu?: SelectionMenu,
  ) {
    const owner = editor.current;
    const documentId = activeDocumentId;
    if (
      !owner ||
      !recoveryReady ||
      busyRef.current ||
      standbyDocumentIdRef.current === documentId ||
      workspaceRef.current.activeId !== documentId ||
      owner.isComposing() ||
      (session.readOnly && action !== "copy")
    )
      return;
    const intent = ++contextSelectionIntent.current;
    const epoch = selectionMenuEpoch.current;
    const ownsAction = () =>
      intent === contextSelectionIntent.current &&
      (!menu || epoch === selectionMenuEpoch.current) &&
      owner === editor.current &&
      documentId === workspaceRef.current.activeId &&
      !busyRef.current;
    const stillWanted = () => ownsAction() && (!menu || menu.isCurrent());
    const pasting = action === "paste" || action === "pastePlain";
    if (pasting) setNotice(null);
    const result =
      action === "paste"
        ? await owner.pasteClipboard(
            () => readWritingClipboard(navigator.clipboard),
            stillWanted,
          )
        : action === "pastePlain"
          ? await owner.pastePlainText(
              () => navigator.clipboard.readText(),
              stillWanted,
            )
          : await owner.copyContextSelection(
              (data) => writeWritingClipboard(navigator.clipboard, data),
              action === "cut",
              stillWanted,
              !menu,
            );
    if (!ownsAction() || result === "cancelled") return;
    if (result === "applied") {
      if (!pasting) setNotice(action === "cut" ? "已剪切。" : "已复制。");
    } else if (result === "empty")
      setNotice(
        pasting ? "剪贴板没有可粘贴的内容。" : "当前没有可复制的内容。",
      );
    else
      setNotice(
        pasting ? "无法粘贴当前剪贴板内容。" : "无法访问剪贴板，选区已保留。",
      );
  }

  function handleTableContextMenuAction(action: TableEditCommand) {
    const menu = selectionMenuRef.current;
    closeSelectionMenu(false);
    if (
      !menu?.table?.availability[action] ||
      !menu.isCurrent() ||
      menu.owner !== editor.current ||
      menu.documentId !== workspaceRef.current.activeId ||
      menu.owner.isComposing() ||
      busyRef.current ||
      !recoveryReady ||
      session.readOnly
    )
      return;
    if (!menu.table.run(action)) menu.owner.focus();
  }

  function closeWritingInsertion() {
    const insertion = writingInsertion;
    setWritingInsertion(null);
    if (
      insertion &&
      insertion.editor === editor.current &&
      insertion.text === insertion.editor.getText()
    ) {
      if (insertion.kind === "tableResize" && insertion.tableResize)
        insertion.editor.restoreTableResizeSelection(insertion.tableResize);
      else if (insertion.kind === "codeLanguage" && insertion.codeLanguage)
        insertion.editor.restoreCodeFenceInfoSelection(insertion.codeLanguage);
      else insertion.editor.restoreSelection(insertion.selection);
      window.requestAnimationFrame(() => {
        if (insertion.editor === editor.current) insertion.editor.focus();
      });
    }
  }

  function finishWritingInsertion(owner: SourceEditor) {
    setWritingInsertion(null);
    window.requestAnimationFrame(() => {
      if (editor.current === owner) owner.focus();
    });
  }

  const selectEditorContext = useCallback(
    (
      kind:
        | "line"
        | "scope"
        | "section"
        | "code"
        | Parameters<SourceEditor["selectDocument"]>[0],
      outlineFrom?: number,
    ) => {
      const target = editors.current.get(activeDocumentId);
      if (
        !target ||
        target.editor !== editor.current ||
        target.host.hidden ||
        busyRef.current ||
        !recoveryReady ||
        target.editor.isComposing()
      )
        return;
      if (pendingLayoutAnchor.current?.editor === target.editor)
        pendingLayoutAnchor.current = null;
      readyPositionReveal.current = null;
      pendingReveal.current = null;
      headingNavigationRequest.current++;
      target.editor.setMode(
        viewLayoutRef.current === "split" ? "source" : editorModeRef.current,
      );
      const intent = ++contextSelectionIntent.current;
      const stillWanted = () =>
        intent === contextSelectionIntent.current &&
        target.editor === editor.current;
      if (kind === "section") {
        setNotice(null);
        void target.editor
          .selectSection(outlineFrom, stillWanted)
          .then((result) => {
            if (result === "missing" && stillWanted())
              setNotice("请将光标放在正文标题或其章节内。");
          });
      } else if (kind === "line" || kind === "scope") {
        target.editor.selectContext(kind, stillWanted);
      } else if (kind === "code") {
        if (!target.editor.selectCodeBody()) {
          target.editor.focus();
          setNotice("当前位置没有可选的代码正文。");
        }
      } else target.editor.selectDocument(kind);
    },
    [activeDocumentId, recoveryReady],
  );

  const revealEditorSelection = useCallback(() => {
    const target = editors.current.get(activeDocumentId);
    if (
      !target ||
      target.editor !== editor.current ||
      target.host.hidden ||
      busyRef.current ||
      !recoveryReady
    )
      return;
    if (pendingLayoutAnchor.current?.editor === target.editor)
      pendingLayoutAnchor.current = null;
    readyPositionReveal.current = null;
    pendingReveal.current = null;
    headingNavigationRequest.current++;
    target.editor.setMode(
      viewLayoutRef.current === "split" ? "source" : editorModeRef.current,
    );
    target.editor.revealSelection();
  }, [activeDocumentId, recoveryReady]);

  const runEditorRangeCommand = useCallback(
    (
      command:
        | "deleteWord"
        | "deleteBlock"
        | "deleteStyleScope"
        | "deleteSentenceOrLine"
        | "duplicateBlock"
        | "duplicateListItems"
        | "moveBlockUp"
        | "moveBlockDown"
        | "moveListItemUp"
        | "moveListItemDown"
        | "moveSectionUp"
        | "moveSectionDown",
      outlineFrom?: number,
    ) => {
      const target = editors.current.get(activeDocumentId);
      if (
        !target ||
        target.editor !== editor.current ||
        target.host.hidden ||
        busyRef.current ||
        !recoveryReady ||
        target.editor.isComposing()
      )
        return;
      if (pendingLayoutAnchor.current?.editor === target.editor)
        pendingLayoutAnchor.current = null;
      readyPositionReveal.current = null;
      pendingReveal.current = null;
      headingNavigationRequest.current++;
      target.editor.setMode(
        viewLayoutRef.current === "split" ? "source" : editorModeRef.current,
      );
      const intent = ++contextSelectionIntent.current;
      const modeIntent = editorModeRef.current,
        layoutIntent = viewLayoutRef.current;
      const isCurrent = () =>
        intent === contextSelectionIntent.current &&
        modeIntent === editorModeRef.current &&
        layoutIntent === viewLayoutRef.current &&
        target.editor === editor.current;
      if (
        command === "moveBlockUp" ||
        command === "moveBlockDown" ||
        command === "moveListItemUp" ||
        command === "moveListItemDown"
      ) {
        const up = command === "moveBlockUp" || command === "moveListItemUp";
        const listOnly =
          command === "moveListItemUp" || command === "moveListItemDown";
        setNotice(null);
        target.editor.moveBlock(
          up ? -1 : 1,
          isCurrent,
          () => {
            if (listOnly) setNotice("当前位置没有可安全换位的同级列表项。");
            else
              setNotice(
                up
                  ? "当前位置没有可安全上移的相邻块。"
                  : "当前位置没有可安全下移的相邻块。",
              );
          },
          listOnly,
        );
      } else if (command === "moveSectionUp" || command === "moveSectionDown") {
        const direction = command === "moveSectionUp" ? -1 : 1;
        setNotice(null);
        const unavailable = () =>
          setNotice(
            outlineFrom === undefined
              ? "请将光标或选区放在有同级相邻章节的正文中。"
              : "此章节与相邻章节换位会改变 Markdown 结构。",
          );
        const started = target.editor.moveSection(
          direction,
          isCurrent,
          unavailable,
          outlineFrom,
        );
        if (!started && outlineFrom !== undefined) unavailable();
      } else if (
        command === "duplicateBlock" ||
        command === "duplicateListItems"
      ) {
        const listOnly = command === "duplicateListItems";
        setNotice(null);
        target.editor.duplicateBlock(
          isCurrent,
          () => {
            setNotice(
              listOnly
                ? "请将光标或选区放在可复制的同级列表项中。"
                : "请将光标放入可复制的 Markdown 块或表格数据行。",
            );
          },
          listOnly,
        );
      } else if (command === "deleteStyleScope") {
        setNotice(null);
        target.editor.deleteStyleScope(isCurrent, () => {
          setNotice("请将光标放入行内样式，或选择同一个样式内的文字。");
        });
      } else if (command === "deleteSentenceOrLine") {
        setNotice(null);
        target.editor.deleteSentenceOrLine(isCurrent, () => {
          setNotice("请将光标放在正文、代码或公式的内容行，或表格数据行。");
        });
      } else target.editor[command](isCurrent);
    },
    [activeDocumentId, recoveryReady],
  );

  const deleteEditorWord = useCallback(
    () => runEditorRangeCommand("deleteWord"),
    [runEditorRangeCommand],
  );
  const deleteEditorBlock = useCallback(
    () => runEditorRangeCommand("deleteBlock"),
    [runEditorRangeCommand],
  );
  const deleteEditorStyleScope = useCallback(
    () => runEditorRangeCommand("deleteStyleScope"),
    [runEditorRangeCommand],
  );
  const deleteEditorSentenceOrLine = useCallback(
    () => runEditorRangeCommand("deleteSentenceOrLine"),
    [runEditorRangeCommand],
  );

  const runDocumentSearch = useCallback(
    (
      action:
        DocumentFindDirection | "selectMatches" | "replace" | "replaceAll",
    ) => {
      if (
        action === "selectMatches" &&
        currentSearchStatus?.kind === "matches" &&
        currentSearchStatus.total > 1000
      ) {
        setNotice("匹配项超过 1,000 处，请缩小查找范围。");
        return;
      }
      const applied = editor.current?.runSearch(
        searchQuery,
        replacement,
        searchOptions,
        action,
      );
      if (!applied) {
        setNotice(
          searchQuery.trim() === ""
            ? "请先输入查找内容。"
            : searchOptions.regularExpression
              ? "没有匹配项，或正则表达式无效。"
              : "没有匹配项。",
        );
      } else {
        if (action === "selectMatches") closeDocumentSearch();
        setNotice(null);
      }
    },
    [
      closeDocumentSearch,
      currentSearchStatus,
      replacement,
      searchOptions,
      searchQuery,
    ],
  );

  const continueDocumentSearch = useCallback(
    (direction: DocumentFindDirection) => {
      if (!recoveryReady || busyRef.current || editor.current?.isComposing())
        return;
      if (searchQuery === "") openDocumentSearch();
      else runDocumentSearch(direction);
    },
    [openDocumentSearch, recoveryReady, runDocumentSearch, searchQuery],
  );

  const navigateAdjacentHeading = useCallback(
    async (direction: -1 | 1) => {
      const target = editor.current;
      if (
        !target ||
        busyRef.current ||
        !recoveryReady ||
        target.isComposing() ||
        standbyDocumentIdRef.current === activeDocumentId
      )
        return;
      if (pendingLayoutAnchor.current?.editor === target)
        pendingLayoutAnchor.current = null;
      readyPositionReveal.current = null;
      pendingReveal.current = null;
      const request = ++headingNavigationRequest.current;
      const stillWanted = () =>
        request === headingNavigationRequest.current &&
        editor.current === target &&
        workspaceRef.current.activeId === activeDocumentId;
      target.focus();
      try {
        const result = await target.revealAdjacentHeading(
          direction,
          stillWanted,
        );
        if (!stillWanted()) return;
        if (result === "missing")
          setNotice(direction === -1 ? "上方没有标题。" : "下方没有标题。");
        else if (result === "revealed")
          setNotice((previous) =>
            previous === "上方没有标题。" || previous === "下方没有标题。"
              ? null
              : previous,
          );
      } catch (error) {
        if (stillWanted()) setNotice(`定位标题失败：${getErrorMessage(error)}`);
      }
    },
    [activeDocumentId, recoveryReady],
  );

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if (handleViewKey(event)) return;
      if (!event.repeat) contextSelectionIntent.current++;
      const appAction =
        event.ctrlKey || event.metaKey
          ? matchShortcut(event, settings.shortcuts)
          : null;
      const fallbackLineJump =
        event.altKey &&
        !event.shiftKey &&
        (event.ctrlKey || event.metaKey) &&
        (event.code === "KeyG" || getShortcutKey(event) === "g");
      if (
        ((appAction === "jumpToLine" || fallbackLineJump) &&
          event.getModifierState("AltGraph")) ||
        (appAction === null &&
          fallbackLineJump &&
          event.target instanceof HTMLElement &&
          event.target.closest(".editor-document-host"))
      ) {
        // Keep AltGr input and reassigned chords out of CodeMirror's
        // built-in Go to line binding without cancelling native input.
        event.stopPropagation();
        return;
      }
      let navigationDirection = matchDocumentNavigationShortcut(event);
      if (
        navigationDirection !== null &&
        document.querySelector("dialog[open]")
      )
        navigationDirection = null;
      const searchField =
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        !event.shiftKey &&
        ["f", "h"].includes(event.key.toLowerCase()) &&
        event.target instanceof HTMLElement &&
        event.target.closest(".editor-document-host, .document-search") &&
        document.querySelector("dialog[open]") === null
          ? event.key.toLowerCase() === "h"
            ? "replace"
            : "find"
          : null;
      const findShortcut = matchDocumentFindShortcut(event);
      const findDirection =
        findShortcut !== null &&
        event.target instanceof HTMLElement &&
        event.target.closest(
          ".editor-document-host, .editor-toolbar, .document-search",
        ) &&
        document.querySelector("dialog[open]") === null
          ? findShortcut
          : null;
      const writingShortcut = matchWritingShortcut(
        event,
        undefined,
        reservedWritingShortcuts,
      );
      const writingCommand =
        writingShortcut !== null &&
        event.target instanceof HTMLElement &&
        event.target.closest(".editor-document-host, .editor-toolbar") &&
        document.querySelector("dialog[open]") === null
          ? writingShortcut
          : null;
      const viewShortcut = matchWritingViewShortcut(event);
      const viewCommand =
        viewShortcut !== null &&
        event.target instanceof HTMLElement &&
        event.target.closest(".editor-document-host, .editor-toolbar") &&
        document.querySelector("dialog[open]") === null
          ? viewShortcut
          : null;
      const headingShortcut = matchHeadingNavigationShortcut(event);
      const headingDirection =
        headingShortcut !== null &&
        event.target instanceof HTMLElement &&
        event.target.closest(".editor-document-host, .editor-toolbar") &&
        document.querySelector("dialog[open]") === null
          ? headingShortcut
          : null;
      const fontShortcut = matchWritingFontShortcut(event);
      const fontCommand =
        appAction === null &&
        fontShortcut !== null &&
        event.target instanceof HTMLElement &&
        event.target.closest(".editor-document-host, .editor-toolbar") &&
        document.querySelector("dialog[open]") === null
          ? fontShortcut
          : null;
      const selectionKey = event.key.toLowerCase();
      const apple = /Mac|iPhone|iPad|iPod/u.test(navigator.platform);
      const deleteWordCommand =
        selectionKey === "d" &&
        event.shiftKey &&
        !event.altKey &&
        !reservedWritingShortcuts.includes("Mod-Shift-d") &&
        (apple
          ? event.metaKey && !event.ctrlKey
          : event.ctrlKey && !event.metaKey) &&
        event.target instanceof HTMLElement &&
        (event.target === document.body ||
          event.target.closest(".editor-document-host, .editor-toolbar")) &&
        document.querySelector("dialog[open]") === null;
      const deleteSentenceLineCommand =
        appAction === null &&
        event.altKey &&
        event.shiftKey &&
        !event.getModifierState("AltGraph") &&
        (apple
          ? event.metaKey && !event.ctrlKey
          : event.ctrlKey && !event.metaKey) &&
        getShortcutKey(event) === "l" &&
        event.target instanceof HTMLElement &&
        Boolean(
          event.target.closest(".editor-document-host, .editor-toolbar"),
        ) &&
        document.querySelector("dialog[open]") === null;
      const moveBlockCommand =
        event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.shiftKey &&
        (event.key === "ArrowUp" || event.key === "ArrowDown") &&
        event.target instanceof HTMLElement &&
        Boolean(
          event.target.closest(".editor-document-host, .editor-toolbar"),
        ) &&
        document.querySelector("dialog[open]") === null
          ? event.key === "ArrowUp"
            ? "moveBlockUp"
            : "moveBlockDown"
          : null;
      const selectCommand =
        (selectionKey === "l" || selectionKey === "e") &&
        !event.altKey &&
        !event.shiftKey &&
        (apple
          ? event.metaKey && !event.ctrlKey
          : event.ctrlKey && !event.metaKey) &&
        event.target instanceof HTMLElement &&
        (event.target === document.body ||
          event.target.closest(".editor-document-host, .editor-toolbar")) &&
        document.querySelector("dialog[open]") === null;
      const revealCommand =
        matchSelectionRevealShortcut(event) &&
        event.target instanceof HTMLElement &&
        (event.target === document.body ||
          event.target.closest(".editor-document-host, .editor-toolbar")) &&
        document.querySelector("dialog[open]") === null;
      const macPlainPasteCommand =
        apple &&
        event.metaKey &&
        event.shiftKey &&
        !event.ctrlKey &&
        !event.altKey &&
        (selectionKey === "v" || event.code === "KeyV") &&
        event.target instanceof HTMLElement &&
        Boolean(event.target.closest(".editor-document-host")) &&
        document.querySelector("dialog[open]") === null;
      if (
        isImeComposing(event) ||
        ((selectCommand ||
          deleteWordCommand ||
          deleteSentenceLineCommand ||
          macPlainPasteCommand ||
          moveBlockCommand !== null ||
          appAction === "closeDocument" ||
          appAction === "quickOpen" ||
          appAction === "workspaceSearch" ||
          appAction === "jumpToLine" ||
          appAction === "toggleWorkspaceFiles" ||
          fontCommand !== null ||
          headingDirection !== null ||
          findDirection !== null ||
          navigationDirection !== null) &&
          editor.current?.isComposing())
      ) {
        // Keep processed IME keys out of editor fallback keymaps without
        // cancelling native composition or input.
        if (
          event.keyCode === 229 ||
          searchField !== null ||
          writingCommand !== null ||
          viewCommand !== null ||
          fontCommand !== null ||
          headingDirection !== null ||
          revealCommand ||
          selectCommand ||
          deleteWordCommand ||
          deleteSentenceLineCommand ||
          macPlainPasteCommand ||
          moveBlockCommand !== null ||
          appAction === "closeDocument" ||
          appAction === "quickOpen" ||
          appAction === "workspaceSearch" ||
          appAction === "jumpToLine" ||
          appAction === "toggleWorkspaceFiles" ||
          findDirection !== null ||
          navigationDirection !== null
        )
          event.stopPropagation();
        return;
      }
      if (navigationDirection !== null) {
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat)
          document
            .querySelector<HTMLButtonElement>(
              `[data-document-navigation="${navigationDirection === 1 ? "next" : "previous"}"]`,
            )
            ?.click();
        return;
      }
      if (headingDirection !== null) {
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) void navigateAdjacentHeading(headingDirection);
        return;
      }
      if (deleteWordCommand) {
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) deleteEditorWord();
        return;
      }
      if (macPlainPasteCommand) {
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) void pasteWritingPlainTextRef.current();
        return;
      }
      if (deleteSentenceLineCommand) {
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) deleteEditorSentenceOrLine();
        return;
      }
      if (moveBlockCommand !== null) {
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) runEditorRangeCommand(moveBlockCommand);
        return;
      }
      if (selectCommand) {
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat)
          selectEditorContext(selectionKey === "l" ? "line" : "scope");
        return;
      }
      if (revealCommand) {
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) revealEditorSelection();
        return;
      }
      if (writingCommand !== null) {
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat && recoveryReady) {
          if (writingCommand === "hardBreak") {
            if (!busyRef.current) editor.current?.format(writingCommand);
          } else if (
            writingCommand === "promoteHeading" ||
            writingCommand === "demoteHeading"
          ) {
            // Editor transactions see a just-pasted heading before React has
            // committed the toolbar's availability feedback.
            if (!busyRef.current) {
              document
                .querySelectorAll<HTMLDetailsElement>(
                  ".editor-toolbar details[open]",
                )
                .forEach((menu) => {
                  menu.open = false;
                });
              editor.current?.format(writingCommand);
            }
          } else
            document
              .querySelector<HTMLButtonElement>(
                `.editor-toolbar [data-format-command="${writingCommand}"]`,
              )
              ?.click();
        }
        return;
      }
      if (viewCommand !== null) {
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat)
          document
            .querySelector<HTMLButtonElement>(
              `.editor-toolbar [data-writing-view="${viewCommand}"]`,
            )
            ?.click();
        return;
      }
      if (fontCommand !== null) {
        event.preventDefault();
        event.stopPropagation();
        if (recoveryReady && !busyRef.current)
          adjustWritingFontSize(fontCommand);
        return;
      }
      if (findDirection !== null) {
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) continueDocumentSearch(findDirection);
        return;
      }
      if (event.repeat) return;
      if (searchField !== null && recoveryReady) {
        event.preventDefault();
        event.stopPropagation();
        openDocumentSearch(
          searchField,
          event.target instanceof HTMLElement &&
            event.target.closest(".editor-document-host") !== null,
        );
        return;
      }
      if (
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        !event.shiftKey &&
        event.key.toLowerCase() === "k" &&
        document.querySelector("dialog[open]") === null &&
        event.target instanceof HTMLElement &&
        event.target.closest(".editor-document-host")
      ) {
        event.preventDefault();
        event.stopPropagation();
        document
          .querySelector<HTMLButtonElement>(
            '.editor-toolbar [data-format-command="link"]',
          )
          ?.click();
        return;
      }
      if (
        event.key === "F2" &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !event.shiftKey
      ) {
        if (
          document.querySelector("dialog[open]") !== null ||
          (event.target instanceof HTMLElement &&
            (event.target.closest('#workspace-files [role="treeitem"]') !==
              null ||
              ["INPUT", "TEXTAREA", "SELECT"].includes(event.target.tagName)))
        )
          return;
        event.preventDefault();
        document
          .querySelector<HTMLButtonElement>('[data-file-action="rename"]')
          ?.click();
        return;
      }
      const action = appAction;
      if (action === null) return;
      if (
        action === "copyMarkdown" &&
        (!(event.target instanceof HTMLElement) ||
          !event.target.closest(".editor-document-host, .editor-toolbar"))
      )
        return;
      event.preventDefault();
      if (action === "commandPalette") {
        if (document.querySelector("dialog[open]") === null)
          setCommandPaletteOpen(true);
        return;
      }
      const modal = document.querySelector<HTMLDialogElement>("dialog[open]");
      if (modal !== null) {
        if (action === "quickOpen" && modal.classList.contains("quick-open")) {
          modal.close();
          closeQuickOpen();
        }
        return;
      }

      if (action === "copyMarkdown") {
        document
          .querySelector<HTMLButtonElement>('[data-copy-format="markdown"]')
          ?.click();
        return;
      }

      if (action === "toggleMode") {
        changeViewLayout("single");
        changeEditorMode(
          editorModeRef.current === "source" ? "hybrid" : "source",
        );
        return;
      }
      if (action === "toggleOutline") {
        toggleOutline();
        return;
      }

      document
        .querySelector<HTMLButtonElement>(`[data-shortcut-action="${action}"]`)
        ?.click();
    };
    // Table-cell inputs handle their editing keys locally. App-level actions
    // such as Save and New must still work while a cell owns keyboard focus.
    window.addEventListener("keydown", handleShortcut, true);
    return () => window.removeEventListener("keydown", handleShortcut, true);
  }, [
    settings.shortcuts,
    reservedWritingShortcuts,
    changeViewLayout,
    changeEditorMode,
    recoveryReady,
    openDocumentSearch,
    revealEditorSelection,
    selectEditorContext,
    deleteEditorWord,
    deleteEditorSentenceOrLine,
    runEditorRangeCommand,
    closeQuickOpen,
    toggleOutline,
    continueDocumentSearch,
    adjustWritingFontSize,
    navigateAdjacentHeading,
    handleViewKey,
  ]);

  const standby = standbyDocumentId === activeDocumentId;
  const documentName = standby ? "未打开文件" : getDocumentName(session.path);
  const activeImageOperations =
    imageOperations?.documentId === activeDocumentId ? imageOperations : null;
  const editUnavailable = busy || !recoveryReady || session.readOnly;
  const activeHistory =
    historyState?.documentId === activeDocumentId ? historyState.history : null;
  const nativeUnavailable =
    busy || !recoveryReady || documentAdapter === undefined;
  const workspaceSearchDisabled =
    busy ||
    !recoveryReady ||
    folderWorkspace === null ||
    !workspaceSearchAvailable;
  const workspaceFilesAction = workspaceFilesHidden
    ? "显示工作区文件"
    : "隐藏工作区文件";
  const navigationLabels = getDocumentNavigationShortcutLabels();
  const boundaryLabels = getDocumentBoundaryShortcutLabels();
  const findShortcutLabels = getDocumentFindShortcutLabels();
  const activeFormats =
    formattingState?.documentId === activeDocumentId
      ? formattingState.context.active
      : undefined;
  const editingListItem =
    activeFormats?.orderedList === true ||
    activeFormats?.bulletList === true ||
    activeFormats?.taskList === true;
  const canUseWritingLinks = !busy && recoveryReady && !standby;
  const toolbarLinkActionsAvailable =
    canUseWritingLinks &&
    formattingState?.documentId === activeDocumentId &&
    formattingState.hasLinkDestination;
  const toolbarEditableLinkAvailable =
    canUseWritingLinks &&
    !editUnavailable &&
    formattingState?.documentId === activeDocumentId &&
    formattingState.hasRemovableLink;
  const paletteLinkActionsAvailable =
    commandPaletteOpen &&
    canUseWritingLinks &&
    editor.current?.getLinkDestination() != null;
  const paletteEditableLinkAvailable =
    commandPaletteOpen &&
    canUseWritingLinks &&
    !editUnavailable &&
    editor.current?.getRemovableLinkTarget() != null;
  const canRevealCurrentOutline = !busy && recoveryReady && !standby;
  function revealCurrentOutline() {
    const current = editor.current;
    if (!canRevealCurrentOutline || !current) return;
    showOutline();
    setPendingOutlineReveal({ documentId: activeDocumentId, editor: current });
  }

  function runToolbarWritingView(
    mode: WritingViewMode | WritingWhitespaceMode,
  ) {
    document
      .querySelector<HTMLButtonElement>(
        `.editor-toolbar [data-writing-view="${mode}"]`,
      )
      ?.click();
  }

  const commandDefinitions: readonly AppCommand[] = [
    {
      id: "undo",
      label: "编辑：撤销",
      keywords: "undo 撤回 返回上一步",
      shortcut: "Ctrl/⌘ Z",
      disabled: editUnavailable || !activeHistory?.canUndo,
      run: () => {
        editor.current?.undo();
      },
    },
    {
      id: "redo",
      label: "编辑：重做",
      keywords: "redo 恢复下一步",
      shortcut: "Ctrl/⌘ Shift Z",
      disabled: editUnavailable || !activeHistory?.canRedo,
      run: () => {
        editor.current?.redo();
      },
    },
    ...createClipboardCommands(
      (format) => {
        void copyWritingContent(format);
      },
      busy || !recoveryReady || standby,
      formatShortcut(settings.shortcuts.copyMarkdown),
    ),
    {
      id: "auto-indent-code-block",
      label: "编辑：自动缩进代码",
      keywords: "auto indent code reindent block 整理代码缩进 围栏 代码对齐",
      disabled:
        editUnavailable ||
        standby ||
        formattingState?.documentId !== activeDocumentId ||
        !formattingState.context.autoIndentCode,
      disabledReason: session.readOnly
        ? "当前文档只读"
        : "先将光标放在支持自动缩进的围栏代码块内",
      run: () => autoIndentCodeBlock(),
    },
    {
      id: "copy-code-block",
      label: "编辑：复制代码块内容",
      keywords: "copy code block content 复制代码正文 围栏 缩进代码",
      disabled:
        busy ||
        !recoveryReady ||
        standby ||
        formattingState?.documentId !== activeDocumentId ||
        !formattingState.context.codeBlock,
      disabledReason: "先将光标放入代码块",
      run: () => {
        void copyWritingContent("code");
      },
    },
    {
      id: "select-code-body",
      label: "编辑：选择代码正文",
      keywords: "select code block body 选择代码块 全选代码 围栏 缩进代码",
      disabled:
        busy ||
        !recoveryReady ||
        standby ||
        formattingState?.documentId !== activeDocumentId ||
        !formattingState.context.codeBlock,
      disabledReason: "先将光标放入代码块",
      run: () => selectEditorContext("code"),
    },
    ...writingClipboardActions.map(({ id, label, keywords, shortcut }) => ({
      id,
      label: `编辑：${label}`,
      keywords,
      shortcut,
      disabled:
        busy ||
        !recoveryReady ||
        standby ||
        (id !== "copy" && session.readOnly),
      run: () => {
        void runWritingClipboardAction(id);
      },
    })),
    ...linkToolbarActions.map(({ command, paletteId, label, keywords }) => ({
      id: paletteId,
      label: `链接：${label}`,
      keywords,
      disabled:
        command === "removeLink"
          ? !paletteEditableLinkAvailable
          : !paletteLinkActionsAvailable,
      disabledReason:
        command === "removeLink"
          ? removeLinkUnavailableReason
          : linkUnavailableReason,
      run: () => {
        void runWritingLinkAction(command);
      },
    })),
    ...formulaCopyActions.map((action): AppCommand => ({
      id: action.id,
      label: `公式：${action.label}`,
      keywords: action.keywords,
      disabled:
        busy ||
        !recoveryReady ||
        standby ||
        formattingState?.documentId !== activeDocumentId ||
        !formattingState.context.formulaCopy,
      disabledReason: "请将光标放到完整的公式中",
      run: () => void copyWritingFormula(action.format),
    })),
    {
      id: "edit-current-formula",
      label: "公式：编辑 LaTeX 公式",
      keywords: "edit latex math equation katex 修改公式 数学公式 公式预览",
      disabled:
        editUnavailable ||
        formattingState?.documentId !== activeDocumentId ||
        !formattingState.context.formula,
      disabledReason: session.readOnly
        ? "当前文档只读"
        : "请将光标放到完整的 LaTeX 公式中",
      run: () => requestWritingInsertion("formulaEdit"),
    },
    ...diagramImageActions.map((action): AppCommand => ({
      id: action.id,
      label: `图表：${action.label}`,
      keywords: action.keywords,
      disabled:
        busy ||
        !recoveryReady ||
        standby ||
        formattingState?.documentId !== activeDocumentId ||
        !formattingState.context.diagramImage,
      disabledReason: "请将光标放到已闭合的 Mermaid 图表中",
      run: () => void runDiagramImageAction(action.id),
    })),
    {
      id: "edit-current-diagram",
      label: "图表：编辑 Mermaid 图表",
      keywords: "edit mermaid diagram 编辑流程图 图表源码",
      disabled:
        editUnavailable ||
        formattingState?.documentId !== activeDocumentId ||
        !formattingState.context.diagram,
      disabledReason: session.readOnly
        ? "当前文档只读"
        : "请将光标放到已闭合的 Mermaid 图表中",
      run: () => requestWritingInsertion("diagramEdit"),
    },
    {
      id: "edit-current-link",
      label: "链接：编辑当前链接",
      keywords: "编辑链接 修改链接地址 edit current hyperlink url",
      disabled: !paletteEditableLinkAvailable,
      disabledReason: session.readOnly
        ? "当前文档只读"
        : "请将光标放在要编辑的链接内，或选中该链接的文字",
      run: editCurrentWritingLink,
    },
    {
      id: "new",
      label: "文件：新建",
      keywords: "new file",
      shortcut: formatShortcut(settings.shortcuts.newDocument),
      disabled: busy || !recoveryReady,
      run: newDocument,
    },
    {
      id: "open",
      label: "文件：打开文档",
      keywords: "open file",
      shortcut: formatShortcut(settings.shortcuts.openDocument),
      disabled: nativeUnavailable,
      run: () => {
        void openDocument();
      },
    },
    {
      id: "quickOpen",
      label: "文件：快速打开",
      keywords: "quick open fuzzy 快速查找 切换文件",
      shortcut: formatShortcut(settings.shortcuts.quickOpen),
      disabled: busy || !recoveryReady,
      run: showQuickOpen,
    },
    {
      id: "workspaceSearch",
      label: "文件：全局搜索",
      keywords: "workspace search find in files 工作区 搜索正文 跨文件",
      shortcut: formatShortcut(settings.shortcuts.workspaceSearch),
      disabled: workspaceSearchDisabled,
      run: showWorkspaceSearch,
    },
    {
      id: "toggleWorkspaceFiles",
      label: `文件：${workspaceFilesAction}`,
      keywords: "workspace sidebar file tree 工作区 侧栏 文件树",
      shortcut: formatShortcut(settings.shortcuts.toggleWorkspaceFiles),
      disabled: folderWorkspace === null,
      run: toggleWorkspaceFiles,
    },
    {
      id: "revealInWorkspace",
      label: "文件：在工作区定位当前文件",
      keywords: "reveal locate current file tree sidebar 文件树 侧栏 当前文档",
      disabled: busy || !recoveryReady || !activeWorkspaceEntry,
      disabledReason: "请打开工作区中的文件",
      run: () => locateWorkspaceEntry(activeWorkspaceEntry),
    },
    {
      id: "reopenClosedFile",
      label: "文件：重新打开关闭的文件",
      keywords: "reopen closed file restore tab 重新打开 关闭文件",
      shortcut: formatShortcut(settings.shortcuts.reopenClosedFile),
      disabled: nativeUnavailable || closedFilePaths.length === 0,
      run: () => {
        void reopenClosedFile();
      },
    },
    {
      id: "folder",
      label: "文件：打开文件夹",
      keywords: "open folder workspace",
      disabled: nativeUnavailable,
      run: () => {
        void openFolderWorkspace();
      },
    },
    {
      id: "save",
      label: "文件：保存",
      keywords: "save",
      shortcut: formatShortcut(settings.shortcuts.saveDocument),
      disabled: nativeUnavailable || session.readOnly,
      run: () => {
        void saveDocument();
      },
    },
    {
      id: "saveAs",
      label: "文件：另存为",
      keywords: "save as",
      shortcut: formatShortcut(settings.shortcuts.saveDocumentAs),
      disabled: nativeUnavailable,
      run: () => {
        void saveDocument(true);
      },
    },
    {
      id: "createUtf8EditableCopy",
      label: "文件：创建 UTF-8 可编辑副本",
      keywords:
        "utf-8 copy editable readonly encoding convert 副本 编码 只读 转换",
      disabled: busy || !recoveryReady || standby || !session.readOnly,
      disabledReason: "当前文档已可编辑",
      run: () => createUtf8EditableCopy(),
    },
    {
      id: "renameDocument",
      label: "文件：重命名",
      keywords: "rename file 文件名",
      shortcut: "F2",
      disabled:
        nativeUnavailable ||
        session.readOnly ||
        session.path === null ||
        session.diskFingerprint === null,
      run: () => openRenameDocument(),
    },
    {
      id: "copyDocumentPath",
      label: "文件：复制文件路径",
      keywords: "copy path 文件位置",
      disabled:
        nativeUnavailable ||
        session.path === null ||
        session.diskFingerprint === null,
      run: () => {
        void runDocumentPathAction("copyPath");
      },
    },
    {
      id: "revealDocument",
      label: "文件：在文件夹中显示",
      keywords: "reveal folder explorer 位置",
      disabled:
        nativeUnavailable ||
        session.path === null ||
        session.diskFingerprint === null,
      run: () => {
        void runDocumentPathAction("reveal");
      },
    },
    {
      id: "resolveDocumentConflict",
      label: "文件：处理外部修改",
      keywords: "conflict reload 磁盘 差异",
      disabled:
        nativeUnavailable || documentConflicts[activeDocumentId] === undefined,
      run: () => openDocumentConflict(),
    },
    {
      id: "resizeTable",
      label: "表格：调整行列尺寸",
      keywords: "表格大小 行数 列数 扩展 缩小 resize table dimensions",
      disabled:
        editUnavailable ||
        formattingState?.documentId !== activeDocumentId ||
        !formattingState.context.tableResize,
      run: () => requestWritingInsertion("tableResize"),
    },
    ...createTableCommands(
      applyTableEdit,
      editUnavailable,
      formattingState?.documentId === activeDocumentId
        ? formattingState.context
        : null,
    ),
    {
      id: "codeLanguage",
      label: "代码块：设置语言",
      keywords:
        "代码语言 高亮 围栏 语言标识 syntax highlighting fence code language",
      disabled:
        editUnavailable ||
        formattingState?.documentId !== activeDocumentId ||
        !formattingState.context.codeLanguage,
      run: () => requestWritingInsertion("codeLanguage"),
    },
    ...textSnippets.map((snippet): AppCommand => ({
      id: `text-snippet-${snippet.id}`,
      label: `片段：${snippet.name}`,
      keywords: "文本片段 插入片段 markdown snippet template 模板",
      disabled: editUnavailable || standby,
      disabledReason: session.readOnly ? "当前文档只读" : "请先打开或新建文档",
      run: () => setNotice(insertWritingText(snippet.text, "片段")),
    })),
    ...createFormattingCommands(
      applyWritingFormat,
      editUnavailable,
      busy || !recoveryReady,
      reservedWritingShortcuts,
      formattingState?.documentId === activeDocumentId
        ? formattingState.context
        : null,
    ).map((command) => ({
      ...command,
      disabled:
        command.disabled ||
        (command.id === "format-promoteHeading" &&
          !(
            formattingState?.documentId === activeDocumentId &&
            isHeadingAdjustmentAvailable(
              "promoteHeading",
              formattingState.context,
            )
          )) ||
        (command.id === "format-demoteHeading" &&
          !(
            formattingState?.documentId === activeDocumentId &&
            isHeadingAdjustmentAvailable(
              "demoteHeading",
              formattingState.context,
            )
          )) ||
        (command.id === "format-taskComplete" &&
          !(
            formattingState?.documentId === activeDocumentId &&
            formattingState.context.taskStatus?.complete
          )) ||
        (command.id === "format-taskIncomplete" &&
          !(
            formattingState?.documentId === activeDocumentId &&
            formattingState.context.taskStatus?.incomplete
          )) ||
        (command.id === "format-hardBreak" &&
          !(
            formattingState?.documentId === activeDocumentId &&
            formattingState.context.hardBreak
          )) ||
        (command.id === "format-inlineMath" &&
          !(
            formattingState?.documentId === activeDocumentId &&
            formattingState.context.inlineMath
          )) ||
        (command.id === "format-tableFromText" &&
          !(
            formattingState?.documentId === activeDocumentId &&
            formattingState.context.tableFromText
          )),
      ...(command.id === "format-inlineMath"
        ? { disabledReason: inlineMathUnavailableReason }
        : command.id === "format-tableFromText"
          ? { disabledReason: tableFromTextUnavailableReason }
          : {}),
    })),
    {
      ...plainTextPasteAction,
      label: `编辑：${plainTextPasteAction.label}`,
      disabled: editUnavailable || standby,
      run: () => {
        void pasteWritingPlainText();
      },
    },
    {
      id: "search",
      label: "查找 / 替换",
      keywords: "find search replace",
      shortcut: "Ctrl/⌘+F",
      disabled: !recoveryReady,
      run: () => openDocumentSearch("find", !searchOpen),
    },
    {
      id: "select-document-all",
      label: "编辑：全选文档",
      keywords: "select all entire document 选择全文 全部选中",
      shortcut: "Ctrl/⌘ A",
      disabled: busy || !recoveryReady || standby,
      run: () => selectEditorContext("all"),
    },
    {
      id: "select-word-or-match",
      label: "编辑：选择单词或下一处匹配",
      keywords: "select word next occurrence 选择当前单词 追加匹配 多光标",
      shortcut: "Ctrl/⌘ D",
      disabled: busy || !recoveryReady || standby,
      run: () => selectEditorContext("word"),
    },
    {
      id: "select-current-line",
      label: "编辑：选择当前行",
      keywords: "select current line row 选行 当前行 表格行",
      shortcut: "Ctrl/⌘ L",
      disabled: busy || !recoveryReady,
      run: () => selectEditorContext("line"),
    },
    {
      id: "delete-current-word",
      label: "编辑：删除当前单词",
      keywords: "delete current word remove 删除单词 当前词 选区",
      shortcut: reservedWritingShortcuts.includes("Mod-Shift-d")
        ? undefined
        : "Ctrl/⌘ Shift D",
      disabled: editUnavailable,
      run: deleteEditorWord,
    },
    {
      id: "delete-current-block",
      label: "编辑：删除段落/块",
      keywords:
        "delete remove current paragraph block 删除段落 当前块 整块 删除块",
      disabled: editUnavailable,
      run: deleteEditorBlock,
    },
    {
      id: "delete-sentence-or-line",
      label: "编辑：删除当前句或行",
      keywords:
        "delete sentence line row 删除句子 删句 删行 删除当前行 代码 公式",
      shortcut: "Ctrl/⌘ Alt Shift L",
      disabled: editUnavailable,
      run: deleteEditorSentenceOrLine,
    },
    {
      id: "duplicate-current-block",
      label: "编辑：复制段落或块到下方",
      keywords:
        "duplicate paragraph block row 就地复制 重复段落 复制列表项 复制当前块",
      disabled: editUnavailable,
      run: () => runEditorRangeCommand("duplicateBlock"),
    },
    {
      id: "move-block-up",
      label: "编辑：上移段落或块",
      keywords: editingListItem
        ? "move paragraph block up 段落上移 向上移动 上移列表项"
        : "move paragraph block up 段落上移 向上移动",
      shortcut: "Alt ↑",
      disabled: editUnavailable,
      run: () => runEditorRangeCommand("moveBlockUp"),
    },
    {
      id: "move-block-down",
      label: "编辑：下移段落或块",
      keywords: editingListItem
        ? "move paragraph block down 段落下移 向下移动 下移列表项"
        : "move paragraph block down 段落下移 向下移动",
      shortcut: "Alt ↓",
      disabled: editUnavailable,
      run: () => runEditorRangeCommand("moveBlockDown"),
    },
    {
      id: "move-section-up",
      label: "编辑：上移当前章节",
      keywords: "move chapter section up 上移章节 移动标题 提前整章",
      disabled: editUnavailable,
      run: () => runEditorRangeCommand("moveSectionUp"),
    },
    {
      id: "move-section-down",
      label: "编辑：下移当前章节",
      keywords: "move chapter section down 下移章节 移动标题 后移整章",
      disabled: editUnavailable,
      run: () => runEditorRangeCommand("moveSectionDown"),
    },
    {
      id: "select-style-scope",
      label: "编辑：选择样式范围",
      keywords: "select style scope cell 选区 样式 范围 单元格",
      shortcut: "Ctrl/⌘ E",
      disabled: busy || !recoveryReady,
      run: () => selectEditorContext("scope"),
    },
    {
      id: "select-section",
      label: "编辑：选择当前章节",
      keywords: "select chapter section 选中整章 选中章节 标题 子节",
      disabled: busy || !recoveryReady,
      run: () => selectEditorContext("section"),
    },
    {
      id: "delete-style-scope",
      label: "编辑：删除样式范围",
      keywords: "delete styled scope inline remove 删除样式 行内 粗体 链接",
      disabled: editUnavailable,
      run: deleteEditorStyleScope,
    },
    {
      id: "reveal-selection",
      label: "编辑：跳转到选区",
      keywords: "jump reveal selection cursor caret 光标 选区 返回 编辑位置",
      shortcut: "Ctrl/⌘ J",
      disabled: busy || !recoveryReady,
      run: revealEditorSelection,
    },
    {
      id: "jump-to-line",
      label: "编辑：跳转到行",
      keywords: "go to line column location 行号 列号 定位 位置",
      shortcut: formatShortcut(settings.shortcuts.jumpToLine),
      disabled: busy || !recoveryReady,
      run: showLineJump,
    },
    {
      id: "jump-document-start",
      label: "编辑：跳到文首",
      keywords: "go to top jump to beginning 文档开头 跳到顶部 首行",
      shortcut: boundaryLabels.start,
      disabled: busy || !recoveryReady || standby,
      run: () => selectEditorContext("start"),
    },
    {
      id: "jump-document-end",
      label: "编辑：跳到文末",
      keywords: "go to bottom jump to end 文档末尾 跳到底部 末行",
      shortcut: boundaryLabels.end,
      disabled: busy || !recoveryReady || standby,
      run: () => selectEditorContext("end"),
    },
    {
      id: "outline",
      label: "视图：切换大纲",
      keywords: "outline",
      shortcut: formatShortcut(settings.shortcuts.toggleOutline),
      run: toggleOutline,
    },
    {
      id: "outline-current",
      label: "视图：定位当前标题",
      keywords: "highlight current heading section 定位当前章节 查找所在章节",
      disabled: !canRevealCurrentOutline,
      disabledReason: "请先打开或新建文档",
      run: revealCurrentOutline,
    },
    ...headingNavigationActions.map(
      ({ id, label, key, keywords, direction }): AppCommand => ({
        id: `heading-${id}`,
        label: `导航：${label}`,
        keywords,
        shortcut: `Alt ${key}`,
        disabled: !canRevealCurrentOutline,
        run: () => void navigateAdjacentHeading(direction),
      }),
    ),
    {
      id: "return-link-origin",
      label: "导航：返回链接来源",
      keywords: "link back return anchor 返回原位 返回阅读 回到链接",
      disabled: !canReturnFromLink,
      disabledReason: "没有可返回的链接位置",
      run: returnFromLink,
    },
    {
      id: "forward-link-destination",
      label: "导航：前往链接目的地",
      keywords: "link forward destination anchor 链接前进 回到目标",
      disabled: !canGoForwardToLink,
      disabledReason: "没有可前进的链接位置",
      run: goForwardToLink,
    },
    ...(["tree", "flat"] as const).map((display): AppCommand => ({
      id: `outline-display-${display}`,
      label: display === "flat" ? "视图：平铺大纲" : "视图：可折叠大纲",
      keywords: `outline display 大纲 显示方式 ${display === "flat" ? "flat expanded 平铺" : "tree collapsible 层级"}`,
      run: () => {
        chooseOutlineDisplay(display);
        showOutline();
      },
    })),
    ...(["source", "hybrid", "split"] as const).map((mode): AppCommand => ({
      id: `view-${mode}`,
      label: `视图：${mode === "source" ? "源码" : mode === "hybrid" ? "混合" : "双栏"}`,
      keywords: mode,
      run: () => {
        changeViewLayout(mode === "split" ? "split" : "single");
        changeEditorMode(mode === "hybrid" ? "hybrid" : "source");
      },
    })),
    {
      id: "image-edit",
      label: "图片：编辑当前图片",
      keywords: "image edit alt",
      disabled: busy || !recoveryReady,
      run: openCurrentImageProperties,
    },
    {
      id: "insert-footnote-reference",
      label: "插入：引用已有脚注",
      keywords:
        "reuse footnote reference existing note 复用 共享脚注 重复引用 注脚",
      disabled: editUnavailable,
      run: () =>
        requestWritingInsertion("footnote", { footnoteReference: true }),
    },
    {
      id: "dictionary-add",
      label: "拼写：将选中词语加入个人词典",
      keywords: "spell dictionary add word",
      disabled: !recoveryReady,
      run: () => {
        addCustomWord(editor.current?.getSelectedText() ?? "");
      },
    },
    {
      id: "export-html",
      label: "导出：带样式 HTML",
      keywords: "export html styled",
      disabled: busy || !recoveryReady,
      run: () => {
        void exportHtml("styled");
      },
    },
    {
      id: "export-plain",
      label: "导出：无样式 HTML",
      keywords: "export html unstyled",
      disabled: busy || !recoveryReady,
      run: () => {
        void exportHtml("unstyled");
      },
    },
    {
      id: "export-png",
      label: "导出：PNG 图片",
      keywords: "export image png",
      disabled: busy || !recoveryReady,
      run: () => {
        void exportImage();
      },
    },
    {
      id: "export-docx",
      label: "导出：DOCX（Pandoc）",
      keywords: "export word docx pandoc",
      disabled: nativeUnavailable,
      run: () => {
        void exportDocx();
      },
    },
    {
      id: "print",
      label: "打印 / PDF",
      keywords: "print export pdf",
      disabled: busy || !recoveryReady,
      run: () => {
        void printDocument();
      },
    },
    {
      id: "export-pdf",
      label: "导出：PDF（含标题书签）",
      keywords: "export pdf bookmark outline 书签",
      disabled:
        busy || !recoveryReady || documentAdapter?.exportPdf === undefined,
      run: () => {
        void exportPdf();
      },
    },
    ...(["appearance", "writing", "shortcuts", "about"] as const).map(
      (section): AppCommand => ({
        id: `settings-${section}`,
        label: `设置：${section === "appearance" ? "外观" : section === "writing" ? "写作" : section === "shortcuts" ? "快捷键" : "关于与反馈"}`,
        keywords: `settings ${section}`,
        run: () => {
          setSettingsSection(section);
          const menu = document.querySelector<HTMLDetailsElement>(
            ".titlebar-actions > .settings-menu:not(.export-menu)",
          );
          if (menu !== null) {
            menu.open = true;
            menu.querySelector<HTMLElement>("summary")?.focus();
          }
        },
      }),
    ),
    {
      id: "customize-toolbar",
      label: "设置：自定义工具栏",
      keywords: "customize toolbar pin 常用格式 固定 排序",
      run: () => setToolbarCustomizationOpen(true),
    },
    {
      id: "manage-plugins",
      label: "插件：管理插件与权限",
      keywords: "plugin extension permission sandbox 插件 管理 权限 沙箱",
      disabled: busy || !recoveryReady,
      run: () => setPluginManagerOpen(true),
    },
    ...pluginRegistry.plugins.map(({ pkg }): AppCommand => ({
      id: `run-plugin-${pkg.manifest.id}`,
      label: `插件：运行 ${pkg.manifest.name}`,
      keywords: `plugin run ${pkg.manifest.id} ${pkg.manifest.name} 插件 运行`,
      disabled: busy || !recoveryReady || standby || runningPluginId !== null,
      disabledReason:
        runningPluginId !== null
          ? "已有插件正在运行"
          : standby
            ? "请先打开或新建文档"
            : undefined,
      run: () => {
        void runInstalledPlugin(pkg.manifest.id);
      },
    })),
    {
      id: "toggle-toolbar-position",
      label:
        settings.toolbarPosition === "top"
          ? "视图：将工具栏移到底部"
          : "视图：将工具栏移到顶部",
      keywords:
        "floating toolbar position 底部浮动工具栏 顶部工具栏 工具栏位置",
      run: toggleToolbarPosition,
    },
    {
      id: "replace",
      label: "替换文本",
      keywords: "find search replace 替换当前 全部替换",
      shortcut: "Ctrl/⌘+H",
      disabled: !recoveryReady,
      run: () => openDocumentSearch("replace", !searchOpen),
    },
    ...(["next", "previous"] as const).map((direction): AppCommand => ({
      id: `find-${direction}`,
      label: direction === "next" ? "查找下一个" : "查找上一个",
      keywords:
        direction === "next" ? "find next 下一处" : "find previous 上一处",
      shortcut: findShortcutLabels[direction].shortcut,
      shortcutAliases: findShortcutLabels[direction].aliases,
      disabled: busy || !recoveryReady,
      run: () => continueDocumentSearch(direction),
    })),
    {
      id: "find-select-matches",
      label: "选中全部匹配",
      keywords: "select all matches select occurrences 查找 多选 批量编辑",
      disabled: busy || !recoveryReady,
      run: () => {
        if (searchQuery === "") openDocumentSearch("find", true);
        else runDocumentSearch("selectMatches");
      },
    },
    ...createWritingViewCommands(runToolbarWritingView, settings),
    ...writingWhitespaceActions.map(
      ({ mode, label, keywords }): AppCommand => ({
        id: `view-${mode}`,
        label:
          mode === "showWhitespace"
            ? `视图：${settings[mode] ? "隐藏" : "显示"}${label}`
            : `视图：${settings[mode] ? "关闭" : "开启"}${label}`,
        keywords,
        run: () => runToolbarWritingView(mode),
      }),
    ),
    ...createWritingWidthCommands(chooseWritingWidth),
    ...createWritingSpacingCommands(chooseWritingSpacing),
    ...createWritingFontCommands(settings.fontSize, adjustWritingFontSize),
    {
      id: "view-focus-editor-toolbar",
      label: "视图：聚焦格式工具栏",
      keywords: "focus editor toolbar keyboard 格式 插入 工具栏 键盘",
      shortcut: "F10",
      run: focusEditorToolbar,
    },
    ...(hasSplitPreview
      ? [
          {
            id: "view-focus-preview",
            label: "视图：聚焦双栏预览",
            keywords: "focus split preview 双栏 阅读 预览 焦点",
            shortcut: "F6",
            run: focusSplitPreview,
          },
          {
            id: "view-focus-source-editor",
            label: "视图：从预览回到编辑",
            keywords: "focus source editor 双栏 返回 正文 焦点",
            shortcut: "F6",
            run: focusEditor,
          },
        ]
      : []),
    ...(fullscreenSupported
      ? [
          {
            id: "view-fullscreen",
            label: fullscreen ? "视图：退出全屏" : "视图：进入全屏",
            keywords: "全屏 窗口 fullscreen full screen",
            shortcut: fullscreenShortcut(),
            disabled: changingFullscreen,
            run: () => void toggleFullscreen(),
          },
        ]
      : []),
    {
      id: "closeDocument",
      label: "文件：关闭当前文档",
      keywords: "close current document tab 关闭 当前文档 标签页",
      shortcut: formatShortcut(settings.shortcuts.closeDocument),
      disabled: busy || !recoveryReady || standby,
      disabledReason: "请先打开或新建文档",
      run: closeActiveDocument,
    },
    ...([-1, 1] as const).map((direction): AppCommand => ({
      id: direction === 1 ? "nextDocument" : "previousDocument",
      label: `文件：${direction === 1 ? "下一个" : "上一个"}文档`,
      keywords:
        direction === 1
          ? "next document tab 下一文档 标签页"
          : "previous document tab 上一文档 标签页",
      shortcut:
        direction === 1 ? navigationLabels.next : navigationLabels.previous,
      shortcutAliases: direction === 1 ? navigationLabels.nextAliases : [],
      disabled: busy || !recoveryReady || standby || workspace.tabs.length < 2,
      disabledReason: "请先打开至少两个文档",
      run: () => navigateDocument(direction),
    })),
  ];
  const commands = commandDefinitions.map((command) => ({
    ...command,
    disabledReason: describeUnavailableCommand(command, {
      busy,
      recoveryReady,
      readOnly: session.readOnly,
      nativeAvailable: documentAdapter !== undefined,
      pdfAvailable: documentAdapter?.exportPdf !== undefined,
      documentSaved: session.path !== null && session.diskFingerprint !== null,
      standby,
    }),
  }));
  const statistics =
    statisticsState?.documentId === activeDocumentId
      ? statisticsState.statistics
      : null;
  const activeOutline =
    outlineState?.documentId === activeDocumentId ? outlineState : null;
  const outlineItems = activeOutline?.items ?? noOutlineItems;
  const outlineReady = Boolean(
    activeOutline && editor.current?.isOutlineCurrent(outlineItems),
  );
  const collapsedOutlineItems =
    activeOutline?.collapsed ?? noCollapsedOutlineItems;
  const currentOutlineItem = activeOutline?.current ?? null;
  const flatOutline = settings.outlineDisplay === "flat";
  const filteringOutline = outlineFilter.trim() !== "";
  const visibleOutlineItems = useMemo(
    () =>
      deriveOutlineView(
        outlineItems,
        outlineFilter,
        flatOutline ? noCollapsedOutlineItems : collapsedOutlineItems,
      ),
    [outlineItems, outlineFilter, flatOutline, collapsedOutlineItems],
  );
  const outlineSectionMoves = useMemo(
    () => deriveOutlineSectionMoves(outlineItems),
    [outlineItems],
  );
  const outlineBranches = useMemo(
    () =>
      outlineItems.filter(
        (item, index) => (outlineItems[index + 1]?.level ?? 0) > item.level,
      ),
    [outlineItems],
  );
  const canExpandOutline =
    outlineReady &&
    !filteringOutline &&
    outlineBranches.some(({ from }) => collapsedOutlineItems.has(from));
  const canCollapseOutline =
    outlineReady &&
    !filteringOutline &&
    outlineBranches.some(({ from }) => !collapsedOutlineItems.has(from));
  function setAllOutlineBranches(collapse: boolean) {
    if (collapse ? !canCollapseOutline : !canExpandOutline) return;
    editor.current?.setOutlineCollapsedItems(outlineItems, () =>
      collapse
        ? new Set(outlineBranches.map(({ from }) => from))
        : noCollapsedOutlineItems,
    );
  }
  const toggleOutlineHeading = useCallback(
    (from: number) => {
      editor.current?.setOutlineCollapsedItems(outlineItems, (current) => {
        const items = new Set(current);
        if (items.has(from)) items.delete(from);
        else items.add(from);
        return items;
      });
    },
    [outlineItems],
  );
  const jumpToOutlineHeading = useCallback(
    (from: number) => {
      const sourceEditor = editor.current;
      if (sourceEditor?.isOutlineCurrent(outlineItems))
        sourceEditor.revealPosition(from);
    },
    [outlineItems],
  );
  const moveOutlineHeading = useCallback(
    (from: number, direction: -1 | 1) => {
      if (!editor.current?.isOutlineCurrent(outlineItems)) return;
      runEditorRangeCommand(
        direction === -1 ? "moveSectionUp" : "moveSectionDown",
        from,
      );
    },
    [outlineItems, runEditorRangeCommand],
  );
  const selectOutlineSection = useCallback(
    (from: number) => {
      if (editor.current?.isOutlineCurrent(outlineItems))
        selectEditorContext("section", from);
    },
    [outlineItems, selectEditorContext],
  );
  const requestOutlinePlacement = useCallback(
    (from: number, trigger: HTMLButtonElement | null) => {
      const owner = editor.current;
      if (
        !owner ||
        editUnavailable ||
        owner.isComposing() ||
        workspaceRef.current.activeId !== activeDocumentId
      )
        return;
      const source = outlineItems.find((item) => item.from === from);
      const targets = owner.getSectionPlacementTargets(outlineItems, from);
      if (!source || targets.length === 0) {
        setNotice("此章节没有可移动到的同级章节。");
        trigger?.focus();
        return;
      }
      setSectionPlacement({
        documentId: activeDocumentId,
        editor: owner,
        items: outlineItems,
        source,
        targets,
        trigger,
      });
    },
    [activeDocumentId, editUnavailable, outlineItems],
  );
  const copyOutlineHeadingLink = useCallback(
    (from: number) => {
      const owner = editor.current;
      if (
        !owner?.isOutlineCurrent(outlineItems) ||
        !recoveryReady ||
        busyRef.current ||
        owner.isComposing() ||
        workspaceRef.current.activeId !== activeDocumentId
      )
        return;
      const text = markdownLinkForOutlineHeading(outlineItems, from);
      if (text !== null)
        void copyPlainText(
          owner,
          activeDocumentId,
          text,
          "已复制 Markdown 标题链接，可粘贴到本文档。",
        );
    },
    [activeDocumentId, copyPlainText, outlineItems, recoveryReady],
  );
  useLayoutEffect(() => {
    // Moving within a large outline only changes the old and new marks.
    // Keep those attributes independent of the memoized heading list.
    const row =
      outlineVisible && currentOutlineItem
        ? document.getElementById(`outline-heading-${currentOutlineItem.from}`)
        : null;
    if (row === outlineMarkedHeading.current) return;
    outlineMarkedHeading.current?.removeAttribute("aria-current");
    row?.setAttribute("aria-current", "location");
    outlineMarkedHeading.current = row;
  }, [currentOutlineItem, outlineVisible, visibleOutlineItems]);
  useLayoutEffect(() => {
    if (!pendingOutlineReveal) return;
    if (
      pendingOutlineReveal.documentId !== activeDocumentId ||
      pendingOutlineReveal.editor !== editor.current ||
      !outlineVisible
    ) {
      setPendingOutlineReveal(null);
      return;
    }
    if (!outlineReady) return;
    if (!currentOutlineItem) {
      setNotice("当前位置之前没有可定位的标题。");
      setPendingOutlineReveal(null);
      return;
    }
    const row = outlineMarkedHeading.current;
    if (row) {
      focusOutlineHeading(row);
      setPendingOutlineReveal(null);
      return;
    }
    if (outlineFilter.trim() !== "") setOutlineFilter("");
    if (!flatOutline) {
      editor.current?.setOutlineCollapsedItems(outlineItems, (collapsed) =>
        expandOutlineAncestors(outlineItems, currentOutlineItem, collapsed),
      );
    }
  }, [
    activeDocumentId,
    currentOutlineItem,
    flatOutline,
    outlineFilter,
    outlineItems,
    outlineReady,
    outlineVisible,
    pendingOutlineReveal,
    visibleOutlineItems,
  ]);

  return (
    <main
      className="app-shell"
      data-theme={settings.theme}
      data-focus-mode={settings.focusMode}
      data-typewriter-mode={settings.typewriterMode}
      data-editor-mode={editorMode}
      data-view-layout={viewLayout}
      data-fullscreen={fullscreen}
      aria-busy={busy || !recoveryReady}
    >
      {compiledDocumentStyles === "" ? null : (
        <style data-md-document-styles>{compiledDocumentStyles}</style>
      )}
      <header className="titlebar">
        <div className="titlebar-leading">
          <h1 className="brand">MDEditor</h1>
          <div
            className="mode-switch"
            role="radiogroup"
            aria-label="编辑器布局"
          >
            <button
              type="button"
              role="radio"
              aria-checked={viewLayout === "single" && editorMode === "source"}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                changeViewLayout("single");
                changeEditorMode("source");
              }}
            >
              源码
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={viewLayout === "single" && editorMode === "hybrid"}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                changeViewLayout("single");
                changeEditorMode("hybrid");
              }}
            >
              混合
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={viewLayout === "split"}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                changeEditorMode("source");
                changeViewLayout("split");
              }}
            >
              双栏
            </button>
          </div>
        </div>
        <span className="document-state" title={session.path ?? undefined}>
          {documentName}
          {isDirty(session) ? " · 未保存" : ""}
        </span>
        <div className="titlebar-actions" aria-label="文档操作">
          {fullscreen ? (
            <button
              type="button"
              title={`退出全屏（${fullscreenShortcut()}）`}
              disabled={changingFullscreen}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                editor.current?.focus();
                void toggleFullscreen();
              }}
            >
              退出全屏
            </button>
          ) : null}
          <button
            type="button"
            title={`命令面板（${formatShortcut(settings.shortcuts.commandPalette)}）`}
            disabled={!recoveryReady}
            onClick={() => setCommandPaletteOpen(true)}
          >
            命令
          </button>
          <EditMenu
            commands={commands}
            standby={standby}
            onKeyDown={handleDisclosureKeyDown}
            onToggle={handleTopMenuToggle}
          />
          <button
            type="button"
            title="查找（Ctrl/⌘ F）/ 替换（Ctrl/⌘ H）"
            disabled={!recoveryReady}
            aria-expanded={searchOpen}
            onClick={() =>
              searchOpen
                ? closeDocumentSearch()
                : openDocumentSearch("find", true)
            }
          >
            查找 / 替换
          </button>
          <details
            className="file-menu"
            onKeyDown={handleDisclosureKeyDown}
            onToggle={handleTopMenuToggle}
          >
            <summary>文件</summary>
            <div
              className="settings-panel file-panel"
              role="group"
              aria-label="文件操作"
            >
              <button
                type="button"
                data-shortcut-action="newDocument"
                disabled={busy || !recoveryReady}
                onClick={(event) => {
                  newDocument();
                  event.currentTarget
                    .closest(".file-menu")
                    ?.removeAttribute("open");
                }}
              >
                新建
              </button>
              <button
                type="button"
                data-shortcut-action="openDocument"
                disabled={!documentAdapter || busy || !recoveryReady}
                onClick={(event) => {
                  void openDocument();
                  event.currentTarget
                    .closest(".file-menu")
                    ?.removeAttribute("open");
                }}
              >
                打开
              </button>
              <button
                type="button"
                disabled={!documentAdapter || busy || !recoveryReady}
                onClick={() => void openFolderWorkspace()}
              >
                打开文件夹
              </button>
              <select
                aria-label="最近文件"
                value=""
                disabled={
                  !documentAdapter ||
                  busy ||
                  !recoveryReady ||
                  recentDocuments.length === 0
                }
                onChange={(event) => {
                  const path = event.currentTarget.value;
                  if (path) void openDocument(path);
                  event.currentTarget
                    .closest(".file-menu")
                    ?.removeAttribute("open");
                }}
              >
                <option value="">最近文件</option>
                {recentDocuments.map((path) => (
                  <option key={path} value={path} title={path}>
                    {getDocumentName(path)}
                  </option>
                ))}
              </select>
              {recentWorkspaces.length > 0 ? (
                <select
                  aria-label="最近文件夹"
                  value=""
                  disabled={nativeUnavailable}
                  onChange={(event) => {
                    const root = event.currentTarget.value;
                    if (root) void openFolderWorkspace(root);
                  }}
                >
                  <option value="">最近文件夹</option>
                  {recentWorkspaces.map((root) => (
                    <option key={root} value={root}>
                      {displayLocalPath(root)}
                    </option>
                  ))}
                </select>
              ) : null}
              <button
                type="button"
                data-shortcut-action="reopenClosedFile"
                disabled={nativeUnavailable || closedFilePaths.length === 0}
                title={formatShortcut(settings.shortcuts.reopenClosedFile)}
                onClick={(event) => {
                  void reopenClosedFile();
                  event.currentTarget
                    .closest(".file-menu")
                    ?.removeAttribute("open");
                }}
              >
                重新打开关闭的文件
              </button>
              <button
                type="button"
                data-shortcut-action="closeDocument"
                disabled={busy || !recoveryReady || standby}
                title={formatShortcut(settings.shortcuts.closeDocument)}
                onClick={(event) => {
                  const menu =
                    event.currentTarget.closest<HTMLDetailsElement>(
                      ".file-menu",
                    );
                  const returnToEditor = menu?.contains(document.activeElement);
                  if (menu) menu.open = false;
                  // Restore the focus owner before opening a confirmation so
                  // canceling does not leave focus on a hidden menu item.
                  if (returnToEditor) editor.current?.focus();
                  closeActiveDocument();
                }}
              >
                关闭当前文档
              </button>
              {([-1, 1] as const).map((direction) => (
                <button
                  key={direction}
                  type="button"
                  data-document-navigation={
                    direction === 1 ? "next" : "previous"
                  }
                  disabled={
                    busy ||
                    !recoveryReady ||
                    standby ||
                    workspace.tabs.length < 2
                  }
                  title={
                    direction === 1
                      ? navigationLabels.next
                      : navigationLabels.previous
                  }
                  onClick={() => navigateDocument(direction)}
                >
                  {direction === 1 ? "下一个文档" : "上一个文档"}
                </button>
              ))}
              <button
                type="button"
                data-shortcut-action="quickOpen"
                title={formatShortcut(settings.shortcuts.quickOpen)}
                disabled={busy || !recoveryReady}
                onClick={showQuickOpen}
              >
                快速打开
              </button>
              <button
                type="button"
                data-shortcut-action="workspaceSearch"
                title={formatShortcut(settings.shortcuts.workspaceSearch)}
                disabled={workspaceSearchDisabled}
                onClick={showWorkspaceSearch}
              >
                全局搜索
              </button>
              {folderWorkspace !== null ? (
                <>
                  <button
                    type="button"
                    data-shortcut-action="toggleWorkspaceFiles"
                    title={formatShortcut(
                      settings.shortcuts.toggleWorkspaceFiles,
                    )}
                    onClick={toggleWorkspaceFiles}
                  >
                    {workspaceFilesAction}
                  </button>
                  <button
                    type="button"
                    disabled={busy || !recoveryReady || !activeWorkspaceEntry}
                    onClick={() => locateWorkspaceEntry(activeWorkspaceEntry)}
                  >
                    在工作区定位当前文件
                  </button>
                </>
              ) : null}
              <button
                type="button"
                data-shortcut-action="saveDocumentAs"
                disabled={
                  !documentAdapter || busy || !recoveryReady || session.readOnly
                }
                onClick={(event) => {
                  void saveDocument(true);
                  event.currentTarget
                    .closest(".file-menu")
                    ?.removeAttribute("open");
                }}
              >
                另存为
              </button>
              <button
                type="button"
                disabled={
                  !documentAdapter ||
                  busy ||
                  !recoveryReady ||
                  session.readOnly ||
                  session.path === null ||
                  session.diskFingerprint === null
                }
                data-file-action="rename"
                title={
                  session.path === null
                    ? "请先保存文件，再重命名"
                    : "修改当前文件名（F2）"
                }
                onClick={(event) => {
                  openRenameDocument();
                  event.currentTarget
                    .closest(".file-menu")
                    ?.removeAttribute("open");
                }}
              >
                重命名…
              </button>
              <button
                type="button"
                disabled={
                  nativeUnavailable ||
                  session.path === null ||
                  session.diskFingerprint === null
                }
                onClick={(event) => {
                  void runDocumentPathAction("copyPath");
                  event.currentTarget
                    .closest(".file-menu")
                    ?.removeAttribute("open");
                }}
              >
                复制文件路径
              </button>
              <button
                type="button"
                disabled={
                  nativeUnavailable ||
                  session.path === null ||
                  session.diskFingerprint === null
                }
                onClick={(event) => {
                  void runDocumentPathAction("reveal");
                  event.currentTarget
                    .closest(".file-menu")
                    ?.removeAttribute("open");
                }}
              >
                在文件夹中显示
              </button>
            </div>
          </details>
          <details
            className="settings-menu"
            onKeyDown={handleDisclosureKeyDown}
            onToggle={handleTopMenuToggle}
          >
            <summary>设置</summary>
            <div className="settings-panel">
              <div
                className="settings-tabs"
                role="tablist"
                aria-label="设置分类"
              >
                {(
                  [
                    ["appearance", "外观"],
                    ["writing", "编辑"],
                    ["shortcuts", "快捷键"],
                    ["about", "关于"],
                  ] as const
                ).map(([section, label]) => (
                  <button
                    key={section}
                    type="button"
                    role="tab"
                    aria-selected={settingsSection === section}
                    aria-controls={`settings-${section}`}
                    onClick={() => setSettingsSection(section)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <section
                id="settings-appearance"
                className="settings-section"
                role="tabpanel"
                aria-label="外观设置"
                hidden={settingsSection !== "appearance"}
              >
                <label>
                  主题
                  <select
                    aria-label="主题"
                    value={settings.theme}
                    onChange={(event) =>
                      updateSettings({
                        ...settings,
                        theme: event.currentTarget
                          .value as AppSettings["theme"],
                      })
                    }
                  >
                    <option value="system">跟随系统</option>
                    <option value="paper">纸张浅色</option>
                    <option value="dark">深色</option>
                  </select>
                </label>
                <label>
                  编辑工具栏位置
                  <select
                    value={settings.toolbarPosition}
                    onChange={(event) =>
                      setToolbarPosition(
                        event.currentTarget.value === "bottom"
                          ? "bottom"
                          : "top",
                      )
                    }
                  >
                    <option value="top">顶部</option>
                    <option value="bottom">底部浮动</option>
                  </select>
                </label>
                <fieldset className="document-theme-settings">
                  <legend>文档主题与 CSS</legend>
                  <label>
                    文档主题
                    <select
                      aria-label="文档主题"
                      value={activeDocumentTheme?.id ?? ""}
                      onChange={(event) =>
                        updateSettings({
                          ...settings,
                          documentThemeId: event.currentTarget.value || null,
                        })
                      }
                    >
                      <option value="">默认文档样式</option>
                      {documentStyleLibrary.themes.map((theme) => (
                        <option key={theme.id} value={theme.id}>
                          {theme.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="document-theme-actions">
                    <input
                      ref={documentThemeInput}
                      className="visually-hidden-file"
                      type="file"
                      accept=".css,text/css"
                      aria-label="选择文档主题 CSS"
                      onChange={(event) =>
                        void installThemeFile(event.currentTarget.files?.[0])
                      }
                    />
                    <button
                      type="button"
                      onClick={() => documentThemeInput.current?.click()}
                    >
                      安装主题 CSS
                    </button>
                    <button
                      type="button"
                      disabled={activeDocumentTheme === null}
                      onClick={deleteActiveDocumentTheme}
                    >
                      移除当前主题
                    </button>
                  </div>
                  <small>
                    安装主题仅允许表现属性，并自动限定在编辑文档、带样式
                    HTML、PNG 与打印表面。
                  </small>
                  <label className="trusted-css-confirmation">
                    <input
                      type="checkbox"
                      checked={trustedCssAcknowledged}
                      onChange={(event) =>
                        setTrustedCssAcknowledged(event.currentTarget.checked)
                      }
                    />
                    我理解受信 CSS 可以改变文档布局
                  </label>
                  <div className="document-theme-actions">
                    <input
                      ref={trustedDocumentCssInput}
                      className="visually-hidden-file"
                      type="file"
                      accept=".css,text/css"
                      aria-label="选择受信文档 CSS"
                      onChange={(event) =>
                        void installTrustedCssFile(
                          event.currentTarget.files?.[0],
                        )
                      }
                    />
                    <button
                      type="button"
                      disabled={!trustedCssAcknowledged}
                      onClick={() => trustedDocumentCssInput.current?.click()}
                    >
                      加载受信 CSS
                    </button>
                    <button
                      type="button"
                      disabled={documentStyleLibrary.trustedCss === null}
                      onClick={removeTrustedDocumentCss}
                    >
                      移除受信 CSS
                    </button>
                  </div>
                  {documentStyleLibrary.trustedCss === null ? null : (
                    <label>
                      <input
                        type="checkbox"
                        checked={settings.trustedDocumentCssEnabled}
                        onChange={(event) =>
                          updateSettings({
                            ...settings,
                            trustedDocumentCssEnabled:
                              event.currentTarget.checked,
                          })
                        }
                      />
                      启用“{documentStyleLibrary.trustedCss.name}”
                    </label>
                  )}
                  <small>
                    即使明确受信，仍拒绝远程资源、@import、固定定位与越界选择器。
                  </small>
                </fieldset>
              </section>
              <section
                id="settings-writing"
                className="settings-section"
                role="tabpanel"
                aria-label="编辑设置"
                hidden={settingsSection !== "writing"}
              >
                <small>
                  编辑区按 Tab 插入制表符或缩进，Shift+Tab
                  减少缩进；表格内切换单元格。 先按 Esc 再按 Tab 可移出编辑区。
                </small>
                <label>
                  字号
                  <input
                    type="range"
                    min={editorFontSize.min}
                    max={editorFontSize.max}
                    value={settings.fontSize}
                    onChange={(event) =>
                      updateSettings({
                        ...settingsRef.current,
                        fontSize: Number(event.currentTarget.value),
                      })
                    }
                  />
                  <output>{settings.fontSize}px</output>
                </label>
                <label>
                  写作区宽度
                  <select
                    value={settings.writingWidth}
                    onChange={(event) =>
                      chooseWritingWidth(
                        resolveWritingWidth(event.currentTarget.value).id,
                      )
                    }
                  >
                    {writingWidthPresets.map(({ id, label }) => (
                      <option key={id} value={id}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                {writingSpacingFields.map(({ id, label }) => (
                  <label key={id}>
                    {label}
                    <select
                      value={settings[id]}
                      onChange={(event) =>
                        chooseWritingSpacing(
                          id,
                          resolveWritingSpacing(event.currentTarget.value),
                        )
                      }
                    >
                      {writingSpacingPresets.map(({ id, label }) => (
                        <option key={id} value={id}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
                <label>
                  <input
                    type="checkbox"
                    checked={settings.lineWrapping}
                    onChange={(event) =>
                      updateSettings({
                        ...settings,
                        lineWrapping: event.currentTarget.checked,
                      })
                    }
                  />
                  自动换行
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={settings.codeLineNumbers}
                    onChange={(event) =>
                      updateSettings({
                        ...settings,
                        codeLineNumbers: event.currentTarget.checked,
                      })
                    }
                  />
                  显示代码块行号
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={settings.wrapPreviewCode}
                    onChange={(event) =>
                      updateSettings({
                        ...settingsRef.current,
                        wrapPreviewCode: event.currentTarget.checked,
                      })
                    }
                  />
                  双栏预览代码自动换行
                </label>
                <label>
                  默认代码块语言
                  <select
                    aria-label="默认代码块语言"
                    value={settings.defaultCodeLanguage}
                    onChange={(event) =>
                      updateSettings({
                        ...settingsRef.current,
                        defaultCodeLanguage: event.currentTarget.value,
                      })
                    }
                  >
                    <option value="">未指定</option>
                    <option value="last-used">
                      {settings.lastCodeLanguage
                        ? `上次使用（${settings.lastCodeLanguage}）`
                        : "上次使用"}
                    </option>
                    {codeLanguageChoices.map(({ id, label }) => (
                      <option key={id} value={id}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={settings.applyCodeLanguageToTypedFences}
                    disabled={settings.defaultCodeLanguage === ""}
                    onChange={(event) =>
                      updateSettings({
                        ...settingsRef.current,
                        applyCodeLanguageToTypedFences:
                          event.currentTarget.checked,
                      })
                    }
                  />
                  手写围栏回车时应用默认语言
                </label>
                <label title="默认手动缩进每级 4 列，自动缩进按代码语言">
                  代码缩进宽度
                  <select
                    aria-label="代码缩进宽度"
                    value={settings.codeIndentWidth ?? ""}
                    onChange={(event) =>
                      updateSettings({
                        ...settingsRef.current,
                        codeIndentWidth: parseCodeIndentWidth(
                          Number(event.currentTarget.value),
                        ),
                      })
                    }
                  >
                    <option value="">默认</option>
                    {codeIndentWidths.map((width) => (
                      <option key={width} value={width}>
                        {width} 个空格
                      </option>
                    ))}
                  </select>
                </label>
                <label title="适用于 JavaScript、TypeScript、JSON、JSONC、CSS、HTML、Python 和 Rust 代码块">
                  <input
                    type="checkbox"
                    checked={settings.autoIndentCodeOnShiftTab}
                    onChange={(event) =>
                      updateSettings({
                        ...settingsRef.current,
                        autoIndentCodeOnShiftTab: event.currentTarget.checked,
                      })
                    }
                  />
                  Shift+Tab 自动缩进所选代码
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={settings.showWhitespace}
                    onChange={(event) =>
                      updateSettings({
                        ...settingsRef.current,
                        showWhitespace: event.currentTarget.checked,
                      })
                    }
                  />
                  显示编辑区空白标记
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={settings.preserveSoftLineBreaks}
                    aria-describedby="soft-line-break-hint"
                    onChange={(event) =>
                      updateSettings({
                        ...settings,
                        preserveSoftLineBreaks: event.currentTarget.checked,
                      })
                    }
                  />
                  在预览和导出中保留段内换行
                </label>
                <small className="settings-hint" id="soft-line-break-hint">
                  保留 Markdown
                  段内的单个换行，适用于双栏预览和各类导出；不修改正文。
                </small>
                <label>
                  <input
                    type="checkbox"
                    checked={settings.preserveConsecutiveSpaces}
                    aria-describedby="consecutive-space-hint"
                    onChange={(event) =>
                      updateSettings({
                        ...settings,
                        preserveConsecutiveSpaces: event.currentTarget.checked,
                      })
                    }
                  />
                  在预览和导出中保留连续空格
                </label>
                <small className="settings-hint" id="consecutive-space-hint">
                  保留正文中连续两个及以上的空格，适用于双栏预览和各类导出；不修改正文。
                </small>
                <label>
                  <input
                    type="checkbox"
                    checked={settings.scriptDelimiters}
                    aria-describedby="script-delimiters-hint"
                    onChange={(event) =>
                      updateSettings({
                        ...settingsRef.current,
                        scriptDelimiters: event.currentTarget.checked,
                      })
                    }
                  />
                  识别 Typora 上标和下标语法
                </label>
                <small className="settings-hint" id="script-delimiters-hint">
                  在混合编辑、预览和导出中识别 X^2^ 和
                  H~2~O。删除线使用两个波浪号。
                </small>
                <label>
                  <input
                    type="checkbox"
                    checked={settings.focusMode}
                    onChange={(event) =>
                      updateSettings({
                        ...settings,
                        focusMode: event.currentTarget.checked,
                      })
                    }
                  />
                  专注模式
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={settings.typewriterMode}
                    onChange={(event) =>
                      updateSettings({
                        ...settings,
                        typewriterMode: event.currentTarget.checked,
                      })
                    }
                  />
                  打字机模式
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={settings.markdownAutoPair}
                    onChange={(event) =>
                      updateSettings({
                        ...settings,
                        markdownAutoPair: event.currentTarget.checked,
                      })
                    }
                  />
                  Markdown 自动配对
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={settings.emojiSuggestions}
                    onChange={(event) =>
                      updateSettings({
                        ...settingsRef.current,
                        emojiSuggestions: event.currentTarget.checked,
                      })
                    }
                  />
                  输入表情名称时显示补全
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={settings.copyMarkdownAsPlainText}
                    aria-describedby="copy-markdown-hint"
                    onChange={(event) =>
                      updateSettings({
                        ...settings,
                        copyMarkdownAsPlainText: event.currentTarget.checked,
                      })
                    }
                  />
                  复制时以 Markdown 作为纯文本
                </label>
                <small className="settings-hint" id="copy-markdown-hint">
                  混合模式普通复制与剪切时，文本编辑器可获得
                  Markdown；富文本目标仍可使用 HTML 格式。
                </small>
                <label>
                  <input
                    type="checkbox"
                    checked={settings.spellcheckEnabled}
                    onChange={(event) =>
                      updateSettings({
                        ...settings,
                        spellcheckEnabled: event.currentTarget.checked,
                      })
                    }
                  />
                  拼写检查（离线）
                </label>
                <label>
                  拼写语言
                  <select
                    aria-label="拼写检查语言"
                    disabled={!settings.spellcheckEnabled}
                    value={settings.spellcheckLanguage}
                    onChange={(event) =>
                      updateSettings({
                        ...settings,
                        spellcheckLanguage: event.currentTarget
                          .value as AppSettings["spellcheckLanguage"],
                      })
                    }
                  >
                    <option value="en-US">English（美国）</option>
                    <option value="en-GB">English（英国）</option>
                  </select>
                </label>
                <small className="settings-hint">
                  词典仅在启用时加载；悬停波浪线可查看并应用替换建议。
                </small>
                <PersonalDictionary
                  words={settings.customWords[settings.spellcheckLanguage]}
                  language={settings.spellcheckLanguage}
                  onAdd={addCustomWord}
                  onRemove={removeCustomWord}
                />
                <label>
                  图片导入目录
                  <select
                    aria-label="图片导入目录"
                    value={settings.imageAssetDirectory}
                    onChange={(event) =>
                      updateSettings({
                        ...settings,
                        imageAssetDirectory: event.currentTarget
                          .value as AppSettings["imageAssetDirectory"],
                      })
                    }
                  >
                    <option value="workspace-assets">
                      工作区根目录 / assets
                    </option>
                    <option value="document-assets">
                      文档所在目录 / assets
                    </option>
                    <option value="document-stem">
                      文档所在目录 / 文档名.assets
                    </option>
                  </select>
                </label>
                <small className="settings-hint">
                  用于选择、粘贴和拖入图片，保留已有图片与引用。单独打开文件时，工作区根目录指文档所在目录。
                </small>
                <label>
                  <input
                    type="checkbox"
                    checked={settings.autoSaveEnabled}
                    onChange={(event) =>
                      updateSettings({
                        ...settings,
                        autoSaveEnabled: event.currentTarget.checked,
                      })
                    }
                  />
                  自动保存已有文件
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={settings.restoreSessionEnabled}
                    onChange={(event) =>
                      updateSettings({
                        ...settings,
                        restoreSessionEnabled: event.currentTarget.checked,
                      })
                    }
                  />
                  启动时恢复上次会话
                </label>
                <small className="settings-hint">
                  恢复已保存文件、文件夹与阅读位置；未保存内容继续通过恢复稿确认恢复。关闭后清除会话路径记录。
                </small>
                <label>
                  自动保存延迟
                  <select
                    aria-label="自动保存延迟"
                    disabled={!settings.autoSaveEnabled}
                    value={settings.autoSaveDelaySeconds}
                    onChange={(event) =>
                      updateSettings({
                        ...settings,
                        autoSaveDelaySeconds: Number(
                          event.currentTarget.value,
                        ) as AutoSaveDelaySeconds,
                      })
                    }
                  >
                    <option value="2">停止输入 2 秒后</option>
                    <option value="5">停止输入 5 秒后</option>
                    <option value="10">停止输入 10 秒后</option>
                    <option value="30">停止输入 30 秒后</option>
                  </select>
                </label>
                <div className="settings-plugin-entry">
                  <button
                    type="button"
                    disabled={busy || !recoveryReady}
                    onClick={() => {
                      const menu = document.querySelector<HTMLDetailsElement>(
                        ".titlebar-actions > .settings-menu:not(.export-menu)",
                      );
                      if (menu !== null) menu.open = false;
                      setPluginManagerOpen(true);
                    }}
                  >
                    管理插件与权限（{pluginRegistry.plugins.length}）
                  </button>
                </div>
              </section>
              <section
                id="settings-shortcuts"
                className="settings-section"
                role="tabpanel"
                aria-label="快捷键设置"
                hidden={settingsSection !== "shortcuts"}
              >
                <fieldset className="shortcut-settings">
                  <legend>快捷键</legend>
                  {SHORTCUT_ACTIONS.map((action) => (
                    <label key={action}>
                      {shortcutNames[action]}
                      <select
                        aria-label={`${shortcutNames[action]}快捷键`}
                        value={settings.shortcuts[action]}
                        onChange={(event) =>
                          updateShortcut(action, event.currentTarget.value)
                        }
                      >
                        {SUPPORTED_SHORTCUTS.map((shortcut) => (
                          <option key={shortcut} value={shortcut}>
                            {formatShortcut(shortcut)}
                          </option>
                        ))}
                      </select>
                    </label>
                  ))}
                </fieldset>
              </section>
              <section
                id="settings-about"
                className="settings-section settings-about"
                role="tabpanel"
                aria-label="关于 MDEditor"
                hidden={settingsSection !== "about"}
              >
                <strong>MDEditor {appVersion}</strong>
                <FeedbackControls
                  appVersion={appVersion}
                  viewMode={viewLayout === "split" ? "split" : editorMode}
                  openExternalUrl={documentAdapter?.openExternalUrl}
                  onNotice={setNotice}
                />
              </section>
            </div>
          </details>
          <details
            className="settings-menu export-menu"
            onKeyDown={handleDisclosureKeyDown}
            onToggle={handleTopMenuToggle}
          >
            <summary>导出</summary>
            <ExportControls
              settings={settings}
              disabled={busy || !recoveryReady}
              nativeAvailable={documentAdapter !== undefined}
              pdfAvailable={documentAdapter?.exportPdf !== undefined}
              pandocStatus={pandocStatus}
              docxReference={docxReference}
              docxReferenceLoading={docxReferenceLoading}
              docxReferenceError={docxReferenceError}
              onDocxReferenceImport={(file) => void importDocxReference(file)}
              onDocxReferenceClear={() => void clearDocxReference()}
              onSettings={updateSettings}
              onImage={() => {
                void exportImage();
              }}
              onHtml={(style) => {
                void exportHtml(style);
              }}
              onDocx={() => {
                void exportDocx();
              }}
              onPdf={() => {
                void exportPdf();
              }}
              onPrint={() => {
                void printDocument();
              }}
              onPandocInstall={() => {
                if (pandocStatus !== null)
                  void documentAdapter?.openExternalUrl(
                    pandocStatus.installUrl,
                  );
              }}
            />
          </details>
          <button
            type="button"
            data-shortcut-action="saveDocument"
            disabled={
              !documentAdapter || busy || !recoveryReady || session.readOnly
            }
            onClick={() => void saveDocument()}
          >
            保存
          </button>
        </div>
      </header>
      {searchOpen ? (
        <section
          className="document-search"
          aria-label="文档查找替换"
          onKeyDown={(event) => {
            if (isImeComposing(event.nativeEvent)) return;
            if (event.key === "Escape") {
              event.preventDefault();
              closeDocumentSearch();
            } else if (event.key === "Enter") {
              if (event.target === searchInput.current) {
                event.preventDefault();
                runDocumentSearch(event.shiftKey ? "previous" : "next");
              } else if (
                replaceOpen &&
                event.target === replacementInput.current &&
                !event.shiftKey &&
                !session.readOnly
              ) {
                event.preventDefault();
                runDocumentSearch("replace");
              }
            }
          }}
        >
          <div className="document-search-query">
            <label>
              查找
              <input
                ref={searchInput}
                type="text"
                aria-label="查找"
                aria-invalid={
                  currentSearchStatus?.kind === "invalid" || undefined
                }
                aria-describedby={
                  searchFeedback ? "document-search-matches" : undefined
                }
                value={searchQuery}
                onChange={(event) => {
                  setSearchQuery(event.currentTarget.value);
                  setSearchOptions((options) =>
                    options.literalSelection
                      ? { ...options, literalSelection: false }
                      : options,
                  );
                }}
              />
            </label>
            <output
              id="document-search-matches"
              role="status"
              aria-atomic="true"
            >
              {searchFeedback}
            </output>
          </div>
          <button
            type="button"
            title={findShortcutLabels.previous.shortcut}
            aria-keyshortcuts={findShortcutLabels.previous.aria}
            onClick={() => runDocumentSearch("previous")}
          >
            上一个
          </button>
          <button
            type="button"
            title={findShortcutLabels.next.shortcut}
            aria-keyshortcuts={findShortcutLabels.next.aria}
            onClick={() => runDocumentSearch("next")}
          >
            下一个
          </button>
          <button
            type="button"
            aria-label={replaceOpen ? "收起替换" : "显示替换"}
            aria-expanded={replaceOpen}
            aria-controls="document-replace-controls"
            onClick={() => openDocumentSearch(replaceOpen ? "find" : "replace")}
          >
            {replaceOpen ? "收起" : "替换"}
          </button>
          <button
            type="button"
            aria-label="选中全部匹配"
            title="选择查找范围内的匹配项以便统一编辑"
            onClick={() => runDocumentSearch("selectMatches")}
          >
            选中匹配
          </button>
          <button
            type="button"
            aria-label="关闭查找替换"
            onClick={closeDocumentSearch}
          >
            关闭
          </button>
          <label>
            <input
              type="checkbox"
              checked={searchOptions.caseSensitive}
              onChange={(event) => {
                const checked = event.currentTarget.checked;
                setSearchOptions((options) => ({
                  ...options,
                  caseSensitive: checked,
                }));
              }}
            />
            区分大小写
          </label>
          <label>
            <input
              type="checkbox"
              checked={searchOptions.wholeWord}
              onChange={(event) => {
                const checked = event.currentTarget.checked;
                setSearchOptions((options) => ({
                  ...options,
                  wholeWord: checked,
                }));
              }}
            />
            全字匹配
          </label>
          <label>
            <input
              type="checkbox"
              checked={searchOptions.regularExpression}
              onChange={(event) => {
                const checked = event.currentTarget.checked;
                setSearchOptions((options) => ({
                  ...options,
                  regularExpression: checked,
                  literalSelection: false,
                }));
              }}
            />
            正则表达式
          </label>
          <label title="将查找和替换限制在所选文本中">
            <input
              type="checkbox"
              checked={searchScoped}
              onChange={() => {
                setNotice(
                  editor.current?.toggleSearchScope()
                    ? null
                    : "请先在正文中选择一段文字，再启用仅选区。",
                );
              }}
            />
            仅选区
          </label>
          <div
            id="document-replace-controls"
            className="document-search-replace"
            role="group"
            aria-label="替换操作"
            hidden={!replaceOpen}
          >
            <label>
              替换
              <input
                ref={replacementInput}
                type="text"
                aria-label="替换"
                placeholder={
                  searchOptions.regularExpression ? "例如 [$0]" : undefined
                }
                title={
                  searchOptions.regularExpression
                    ? "$0 引用完整匹配，$1 引用第一组，$$ 输入美元符号"
                    : undefined
                }
                aria-description={
                  searchOptions.regularExpression
                    ? "$0 引用完整匹配，$1 引用第一组，$$ 输入美元符号"
                    : undefined
                }
                value={replacement}
                onChange={(event) => setReplacement(event.currentTarget.value)}
              />
            </label>
            <button
              type="button"
              disabled={session.readOnly}
              onClick={() => runDocumentSearch("replace")}
            >
              替换当前
            </button>
            <button
              type="button"
              disabled={session.readOnly}
              onClick={() => runDocumentSearch("replaceAll")}
            >
              全部替换
            </button>
          </div>
        </section>
      ) : null}
      <div
        className="document-notice"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        {visibleNotice}
      </div>
      <nav className="document-tabs" aria-label="打开的文档" hidden={standby}>
        <div className="document-tabs-inner">
          <div role="tablist" aria-label="文档标签页">
            {workspace.tabs.map((tab, index) => {
              const tabName =
                tab.session.path === null
                  ? `未命名 ${index + 1}`
                  : getDocumentName(tab.session.path);
              const dirty = isDirty(tab.session);
              return (
                <div
                  className="document-tab"
                  role="presentation"
                  data-active={tab.id === activeDocumentId}
                  key={tab.id}
                >
                  <button
                    type="button"
                    id={`workspace-tab-${index}`}
                    role="tab"
                    aria-controls="editor-workspace"
                    aria-selected={tab.id === activeDocumentId}
                    tabIndex={tab.id === activeDocumentId ? 0 : -1}
                    title={tab.session.path ?? tabName}
                    disabled={busy}
                    onClick={() =>
                      dispatchWorkspace({ type: "activate", id: tab.id })
                    }
                    onContextMenu={(event) => {
                      if (busy || !recoveryReady) return;
                      event.preventDefault();
                      setTabMenu({
                        documentId: tab.id,
                        x: event.clientX,
                        y: event.clientY,
                      });
                    }}
                    onKeyDown={(event) => {
                      if (
                        event.key === "ContextMenu" ||
                        (event.key === "F10" && event.shiftKey)
                      ) {
                        event.preventDefault();
                        const bounds =
                          event.currentTarget.getBoundingClientRect();
                        setTabMenu({
                          documentId: tab.id,
                          x: bounds.left,
                          y: bounds.bottom,
                        });
                      } else handleTabKeyDown(event, index);
                    }}
                  >
                    <span>{tabName}</span>
                    {dirty ? (
                      <span className="tab-dirty" aria-label="未保存">
                        ●
                      </span>
                    ) : null}
                  </button>
                </div>
              );
            })}
          </div>
          {/* Close buttons are visual overlays; the tablist owns only tabs. */}
          <div className="document-tab-close-layer">
            {workspace.tabs.map((tab, index) => {
              const tabName =
                tab.session.path === null
                  ? `未命名 ${index + 1}`
                  : getDocumentName(tab.session.path);
              return (
                <div className="document-tab-close-slot" key={tab.id}>
                  <button
                    type="button"
                    className="tab-close"
                    aria-label={`关闭 ${tabName}`}
                    title={`关闭 ${tabName}`}
                    disabled={busy}
                    onClick={() => {
                      void closeDocument(tab.id);
                    }}
                  >
                    ×
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </nav>
      {tabMenu !== null ? (
        <DocumentTabMenu
          x={tabMenu.x}
          y={tabMenu.y}
          canRename={
            !busy &&
            !workspace.tabs.find(({ id }) => id === tabMenu.documentId)?.session
              .readOnly &&
            workspace.tabs.some(
              ({ id, session: value }) =>
                id === tabMenu.documentId &&
                value.path !== null &&
                value.diskFingerprint !== null,
            )
          }
          canAccessPath={
            !busy &&
            workspace.tabs.some(
              ({ id, session: value }) =>
                id === tabMenu.documentId &&
                value.path !== null &&
                value.diskFingerprint !== null,
            )
          }
          canRevealInWorkspace={
            !busy && recoveryReady && tabMenuWorkspaceEntry !== undefined
          }
          onAction={handleTabMenuAction}
          onClose={closeTabMenu}
        />
      ) : null}
      {selectionMenu?.documentId === activeDocumentId ? (
        <EditorSelectionMenu
          x={selectionMenu.x}
          y={selectionMenu.y}
          readOnly={session.readOnly}
          onClose={closeSelectionMenu}
          link={selectionMenu.linkDestination !== undefined}
          editableLink={selectionMenu.editableLink !== undefined}
          hasSelection={selectionMenu.hasSelection}
          code={selectionMenu.code}
          hasFormula={selectionMenu.formula !== undefined}
          hasDiagram={selectionMenu.diagramSource !== undefined}
          table={selectionMenu.table}
          onTableAction={handleTableContextMenuAction}
          onAction={(action) => {
            void handleSelectionMenuAction(action);
          }}
        />
      ) : null}
      {documentConflicts[activeDocumentId] !== undefined ? (
        <section className="document-conflict-banner" aria-label="外部修改提示">
          <span>
            “{getDocumentName(session.path)}
            ”的磁盘内容已变化，当前编辑已保留，自动保存已暂停。
          </span>
          <button
            type="button"
            disabled={busy}
            onClick={() => openDocumentConflict()}
          >
            查看并处理
          </button>
        </section>
      ) : null}
      <section
        id="editor-workspace"
        className="workspace"
        onFocusCapture={
          workspaceFilesOverlayOpen
            ? dismissWorkspaceOverlayForTarget
            : undefined
        }
        onPointerDownCapture={
          workspaceFilesOverlayOpen
            ? dismissWorkspaceOverlayForTarget
            : undefined
        }
        role={standby ? "region" : "tabpanel"}
        aria-label={standby ? "Markdown 编辑区" : undefined}
        aria-labelledby={
          standby ? undefined : `workspace-tab-${activeTabIndex}`
        }
      >
        <EditorToolbar
          toolbarRef={editorToolbar}
          quickCommands={settings.toolbarCommands}
          position={settings.toolbarPosition}
          onTogglePosition={toggleToolbarPosition}
          linkActionsAvailable={toolbarLinkActionsAvailable}
          editableLinkAvailable={toolbarEditableLinkAvailable}
          onEditLink={editCurrentWritingLink}
          onImageProperties={openCurrentImageProperties}
          onEditDiagram={() => requestWritingInsertion("diagramEdit")}
          onDiagramImage={(action) => void runDiagramImageAction(action)}
          onEditFormula={() => requestWritingInsertion("formulaEdit")}
          onFinishMathBlock={() => {
            if (!busyRef.current && recoveryReady)
              editor.current?.finishMathBlock();
          }}
          onLinkAction={runToolbarLinkAction}
          onCustomize={() => setToolbarCustomizationOpen(true)}
          reservedShortcuts={reservedWritingShortcuts}
          copyDisabled={busy || !recoveryReady || standby}
          copyShortcut={formatShortcut(settings.shortcuts.copyMarkdown)}
          onCopyFormat={(format) => {
            void copyWritingContent(format);
          }}
          onCopyFormula={(format) => void copyWritingFormula(format)}
          onPastePlainText={() => {
            void pasteWritingPlainText();
          }}
          disabled={!recoveryReady || session.readOnly}
          commands={commands}
          history={activeHistory}
          onHistory={(command) => {
            editor.current?.[command]();
          }}
          context={
            formattingState?.documentId === activeDocumentId
              ? formattingState.context
              : null
          }
          outlineOpen={outlineVisible}
          focusMode={settings.focusMode}
          typewriterMode={settings.typewriterMode}
          codeLineNumbers={settings.codeLineNumbers}
          writingWidth={settings.writingWidth}
          writingSpacing={settings}
          onWritingSpacing={chooseWritingSpacing}
          onWritingWidth={chooseWritingWidth}
          headingNavigationDisabled={!canRevealCurrentOutline}
          onNavigateHeading={(direction) =>
            void navigateAdjacentHeading(direction)
          }
          fontSize={settings.fontSize}
          whitespace={settings}
          fullscreen={
            fullscreenSupported
              ? {
                  active: fullscreen,
                  changing: changingFullscreen,
                  shortcut: fullscreenShortcut(),
                  onToggle: toggleFullscreen,
                }
              : null
          }
          onAdjustWritingFont={adjustWritingFontSize}
          onFocusPreview={hasSplitPreview ? focusSplitPreview : undefined}
          onReturnFromLink={canReturnFromLink ? returnFromLink : undefined}
          onGoForwardToLink={canGoForwardToLink ? goForwardToLink : undefined}
          onOutline={toggleOutline}
          onFormat={applyWritingFormat}
          navigationDisabled={busy || !recoveryReady}
          onReturnToEditor={focusEditor}
          onEdit={(command) => {
            if (command === "selectLine") selectEditorContext("line");
            else if (command === "selectScope") selectEditorContext("scope");
            else if (command === "selectSection")
              selectEditorContext("section");
            else runEditorRangeCommand(command);
          }}
          onToggleWritingView={(mode) => {
            const current = settingsRef.current;
            updateSettings({ ...current, [mode]: !current[mode] });
          }}
          onTable={applyTableEdit}
          onTableResize={() => requestWritingInsertion("tableResize")}
          onCodeLanguage={() => requestWritingInsertion("codeLanguage")}
        />
        <div className="workspace-body">
          {workspaceFilesOverlayOpen ? (
            <button
              type="button"
              className="workspace-files-backdrop"
              tabIndex={-1}
              aria-label="收起工作区侧栏并返回编辑"
              onClick={returnToEditorFromWorkspaceFiles}
            />
          ) : null}
          {folderWorkspace === null ? null : (
            <WorkspaceFiles
              key={folderWorkspace.root}
              workspace={folderWorkspace}
              hidden={workspaceFilesHidden}
              activeEntry={activeWorkspaceEntry}
              revealRef={workspaceFileTree}
              busy={busy}
              onOpen={(entry) => void openFolderDocument(entry)}
              canInsertLink={
                activeWorkspaceEntry !== undefined && !editUnavailable
              }
              onInsertLink={insertWorkspaceFileLink}
              linkDropPoint={(x, y) =>
                editor.current?.documentLinkDropPoint(x, y) ?? null
              }
              onRefresh={() => void refreshFolderWorkspace()}
              onSwitchFolder={() =>
                void openFolderWorkspace(folderWorkspace.root)
              }
              onClose={() => void closeFolderWorkspace()}
              onCreateFile={createFolderDocument}
              onCreateDirectory={createFolderDirectory}
              onImportImage={importFolderImage}
              onInspectImages={inspectFolderImages}
              onConsolidateImages={consolidateFolderImages}
              onOpenImageIssue={openFolderImageIssue}
              onMove={moveFolderEntry}
              onCopy={copyFolderEntry}
              onCopyImageWithReferences={copyFolderImageWithReferences}
              onDelete={deleteFolderEntry}
              searchAvailable={workspaceSearchAvailable}
              searchFocusRequest={workspaceSearchFocusRequest}
              searchPhase={workspaceSearchState.phase}
              searchMatches={workspaceSearchState.matches}
              searchTruncated={workspaceSearchState.truncated}
              onOpenSearchMatch={openFolderSearchMatch}
              onStartSearch={startFolderSearch}
              onCancelSearch={cancelFolderSearch}
              onExitSearch={returnToEditorFromWorkspaceFiles}
              onDismissOverlay={
                workspaceFilesOverlayOpen
                  ? returnToEditorFromWorkspaceFiles
                  : undefined
              }
            />
          )}
          {outlineVisible ? (
            <nav
              ref={outlinePanel}
              className="outline-panel"
              aria-label="文档大纲"
              aria-description="上下方向键浏览标题，左右方向键操作分支，Enter 跳转，Esc 返回编辑器。"
            >
              <div className="outline-controls">
                <div className="outline-heading">
                  <strong>文档大纲</strong>
                  <span>
                    {visibleOutlineItems.length === outlineItems.length
                      ? `${outlineItems.length} 个标题`
                      : `${visibleOutlineItems.length} / ${outlineItems.length} 个标题`}
                  </span>
                  <select
                    aria-label="大纲显示方式"
                    value={settings.outlineDisplay}
                    onChange={(event) =>
                      chooseOutlineDisplay(
                        event.currentTarget.value === "flat" ? "flat" : "tree",
                      )
                    }
                  >
                    <option value="tree">可折叠</option>
                    <option value="flat">平铺</option>
                  </select>
                </div>
                {!flatOutline && outlineBranches.length > 0 ? (
                  <div className="outline-branches">
                    <button
                      type="button"
                      aria-disabled={!canExpandOutline}
                      onClick={() => setAllOutlineBranches(false)}
                    >
                      全部展开
                    </button>
                    <button
                      type="button"
                      aria-disabled={!canCollapseOutline}
                      onClick={() => setAllOutlineBranches(true)}
                    >
                      全部折叠
                    </button>
                  </div>
                ) : null}
                <div className="outline-tools">
                  <label className="outline-filter">
                    <span>筛选标题</span>
                    <input
                      type="search"
                      aria-label="筛选大纲"
                      aria-description="按向下键浏览结果，或按 Enter 跳转到第一个匹配标题。"
                      value={outlineFilter}
                      placeholder="筛选标题…"
                      onChange={(event) =>
                        setOutlineFilter(event.currentTarget.value)
                      }
                      onKeyDown={(event) => {
                        if (
                          !outlineReady ||
                          !visibleOutlineItems.length ||
                          event.altKey ||
                          event.ctrlKey ||
                          event.metaKey ||
                          event.shiftKey ||
                          isImeComposing(event.nativeEvent)
                        )
                          return;
                        if (
                          event.key === "Enter" &&
                          filteringOutline &&
                          !event.repeat
                        ) {
                          event.preventDefault();
                          jumpToOutlineHeading(visibleOutlineItems[0]!.from);
                        } else if (event.key === "ArrowDown") {
                          const first =
                            outlinePanel.current?.querySelector<HTMLButtonElement>(
                              ".outline-jump:not(:disabled)",
                            );
                          if (first) {
                            event.preventDefault();
                            focusOutlineHeading(first);
                          }
                        }
                      }}
                    />
                  </label>
                  <button
                    type="button"
                    className="outline-reveal"
                    onClick={revealCurrentOutline}
                    disabled={!canRevealCurrentOutline || !currentOutlineItem}
                  >
                    定位当前标题
                  </button>
                </div>
              </div>
              {!activeOutline ? (
                <p className="outline-empty" role="status">
                  正在分析标题…
                </p>
              ) : outlineItems.length === 0 ? (
                <p className="outline-empty">暂无标题</p>
              ) : visibleOutlineItems.length === 0 ? (
                <p className="outline-empty">没有匹配的标题</p>
              ) : (
                <DocumentOutlineList
                  key={activeDocumentId}
                  items={visibleOutlineItems}
                  outlineSnapshot={outlineItems}
                  collapsed={collapsedOutlineItems}
                  updating={!outlineReady}
                  filtering={filteringOutline}
                  flat={flatOutline}
                  sectionMoves={outlineSectionMoves}
                  actionsDisabled={busy || !recoveryReady || !outlineReady}
                  moveDisabled={editUnavailable}
                  onToggle={toggleOutlineHeading}
                  onJump={jumpToOutlineHeading}
                  onMove={moveOutlineHeading}
                  onPlace={requestOutlinePlacement}
                  onSelect={selectOutlineSection}
                  onCopyLink={copyOutlineHeadingLink}
                  onReturnToEditor={focusEditor}
                />
              )}
            </nav>
          ) : null}
          <div className="editor-pane">
            <div
              ref={editorHost}
              className="editor-host"
              data-md-document-style={
                compiledDocumentStyles === "" ? undefined : "true"
              }
            />
          </div>
          {viewLayout === "split" ? (
            <section
              ref={splitPreviewPane}
              className="split-preview"
              aria-label="文档预览"
            >
              <div className="split-preview-heading">
                <span>预览 · {documentName}</span>
                <div className="split-preview-actions">
                  {canReturnFromLink ? (
                    <button type="button" onClick={returnFromLink}>
                      返回链接来源
                    </button>
                  ) : null}
                  {canGoForwardToLink ? (
                    <button type="button" onClick={goForwardToLink}>
                      前往链接目的地
                    </button>
                  ) : null}
                  <button
                    type="button"
                    aria-keyshortcuts="F6"
                    title="回到编辑（F6）"
                    onClick={focusEditor}
                  >
                    回到编辑
                  </button>
                  <label>
                    <input
                      type="checkbox"
                      aria-label="预览代码换行"
                      checked={settings.wrapPreviewCode}
                      onChange={(event) =>
                        updateSettings({
                          ...settingsRef.current,
                          wrapPreviewCode: event.currentTarget.checked,
                        })
                      }
                    />
                    代码换行
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={settings.synchronizedScrolling}
                      onChange={(event) =>
                        updateSettings({
                          ...settings,
                          synchronizedScrolling: event.currentTarget.checked,
                        })
                      }
                    />
                    同步滚动
                  </label>
                </div>
              </div>
              {splitPreviewError === null ? (
                hasSplitPreview ? (
                  <SplitPreview
                    onViewKey={handleViewKey}
                    onOpenLink={openPreviewLink}
                    onRememberLinkJump={rememberPreviewLinkJump}
                    linkReturn={
                      previewLinkReturn?.documentId === activeDocumentId
                        ? previewLinkReturn.anchor
                        : undefined
                    }
                    onLinkReturnApplied={clearPreviewLinkReturn}
                    html={splitPreviewHtml}
                    getSourceEditor={getSourceEditor}
                    synchronized={settings.synchronizedScrolling}
                    codeLineNumbers={settings.codeLineNumbers}
                    wrapCode={settings.wrapPreviewCode}
                    lineHeight={writingLineHeights[settings.writingLineSpacing]}
                    paragraphGap={
                      writingParagraphGaps[settings.writingParagraphSpacing]
                        .preview
                    }
                    current={
                      splitPreviewIdentity.revision === session.currentRevision
                    }
                    positions={previewPositions}
                    documentId={activeDocumentId}
                  />
                ) : (
                  <p role="status">正在更新预览…</p>
                )
              ) : (
                <p role="status">预览失败：{splitPreviewError}</p>
              )}
            </section>
          ) : null}
        </div>
      </section>
      {renameDocumentTarget?.documentId === activeDocumentId ? (
        <RenameDocument
          key={renameDocumentTarget.documentId}
          name={getDocumentName(renameDocumentTarget.path)}
          path={renameDocumentTarget.path}
          busy={busy}
          error={renameDocumentError}
          onRename={(name) => {
            void renameCurrentDocument(name);
          }}
          onClose={() => {
            setRenameDocumentTarget(null);
            window.requestAnimationFrame(() => editor.current?.focus());
          }}
        />
      ) : null}
      {conflictTarget?.documentId === activeDocumentId ? (
        <DocumentConflict
          key={conflictTarget.documentId}
          name={getDocumentName(conflictTarget.path)}
          current={
            editor.current?.getText() ??
            pendingTexts.current.get(activeDocumentId) ??
            ""
          }
          disk={conflictDisk?.text ?? null}
          loading={conflictLoading}
          busy={busy}
          error={conflictError}
          readOnly={
            session.readOnly || (conflictDisk?.session.readOnly ?? false)
          }
          onApplyHunk={applyConflictHunk}
          onSaveMerge={() => {
            void saveMergedDocument();
          }}
          onRefresh={() => {
            if (conflictTarget !== null) void loadConflictDisk(conflictTarget);
          }}
          onReload={() => {
            void reloadConflictedDocument();
          }}
          onSaveCopy={() => {
            if (conflictTarget !== null)
              void saveDocument(true, conflictTarget.path).then((saved) => {
                if (saved) closeDocumentConflict();
              });
          }}
          onClose={closeDocumentConflict}
        />
      ) : null}
      {toolbarCustomizationOpen ? (
        <ToolbarCustomization
          value={settings.toolbarCommands}
          reservedShortcuts={reservedWritingShortcuts}
          onApply={(toolbarCommands) =>
            updateSettings({ ...settingsRef.current, toolbarCommands })
          }
          onClose={() => {
            setToolbarCustomizationOpen(false);
            editor.current?.focus();
          }}
        />
      ) : null}
      {pluginManagerOpen ? (
        <PluginManagerDialog
          registry={pluginRegistry}
          busy={busy || !recoveryReady}
          documentUnavailable={standby}
          runningPluginId={runningPluginId}
          onInstall={installPlugin}
          onSetPermissions={updatePluginGrant}
          onRun={runInstalledPlugin}
          onUninstall={removePlugin}
          onClose={() => {
            setPluginManagerOpen(false);
            editor.current?.focus();
          }}
        />
      ) : null}
      {commandPaletteOpen ? (
        <CommandPalette
          commands={commands}
          documentId={activeDocumentId}
          onClose={() => {
            setCommandPaletteOpen(false);
            editor.current?.focus();
          }}
        />
      ) : null}
      {quickOpenVisible ? (
        <QuickOpen
          tabs={standby ? [] : workspace.tabs}
          recent={recentDocuments}
          workspace={folderWorkspace}
          onClose={closeQuickOpen}
          onOpen={openQuickOpenItem}
        />
      ) : null}
      {lineJump !== null ? (
        <GoToLine
          initial={lineJump.initial}
          resolve={resolveLineJump}
          onJump={applyLineJump}
          onClose={() => setLineJump(null)}
        />
      ) : null}
      {sectionPlacement?.documentId === activeDocumentId ? (
        <SectionPlacementDialog
          section={sectionPlacement.source.text}
          targets={sectionPlacement.targets}
          disabled={editUnavailable}
          onClose={() => {
            const { editor: owner, trigger } = sectionPlacement;
            setSectionPlacement(null);
            window.requestAnimationFrame(() => {
              if (editor.current !== owner) return;
              if (trigger?.isConnected && !trigger.disabled) trigger.focus();
              else owner.focus();
            });
          }}
          onApply={async (target, side, stillWanted) => {
            const {
              editor: owner,
              documentId,
              items,
              source,
            } = sectionPlacement;
            const isActive = () =>
              stillWanted() &&
              owner === editor.current &&
              workspaceRef.current.activeId === documentId &&
              !busyRef.current;
            if (
              editUnavailable ||
              !isActive() ||
              !owner.isOutlineCurrent(items)
            )
              return "文档已变化，请关闭后重新选择章节。";
            if (pendingLayoutAnchor.current?.editor === owner)
              pendingLayoutAnchor.current = null;
            readyPositionReveal.current = null;
            pendingReveal.current = null;
            headingNavigationRequest.current++;
            const intent = ++contextSelectionIntent.current;
            const result = await owner.placeSection(
              items,
              source.from,
              target,
              side,
              () => isActive() && intent === contextSelectionIntent.current,
            );
            if (result === "applied") {
              setSectionPlacement(null);
              window.requestAnimationFrame(() => {
                if (editor.current === owner) owner.focus();
              });
              return null;
            }
            return result === "cancelled"
              ? "编辑位置已变化，请重新选择章节。"
              : "无法在保留 Markdown 结构的情况下移动到此位置。";
          }}
        />
      ) : null}
      {writingInsertion?.documentId === activeDocumentId ? (
        writingInsertion.kind === "writingSymbols" ? (
          <SymbolPicker
            disabled={editUnavailable}
            onClose={closeWritingInsertion}
            onInsert={(text) => {
              const problem = insertWritingText(text, "符号", writingInsertion);
              if (!problem) setWritingInsertion(null);
              return problem;
            }}
          />
        ) : writingInsertion.kind === "textSnippets" ? (
          <TextSnippetDialog
            snippets={textSnippets}
            selection={
              Math.abs(
                writingInsertion.selection.anchor -
                  writingInsertion.selection.head,
              ) <= textSnippetLimits.text
                ? writingInsertion.text.slice(
                    Math.min(
                      writingInsertion.selection.anchor,
                      writingInsertion.selection.head,
                    ),
                    Math.max(
                      writingInsertion.selection.anchor,
                      writingInsertion.selection.head,
                    ),
                  )
                : ""
            }
            disabled={editUnavailable}
            onChange={updateTextSnippets}
            onClose={closeWritingInsertion}
            onInsert={(snippet) => {
              const current = textSnippets.find(({ id }) => id === snippet.id);
              if (
                current?.name !== snippet.name ||
                current.text !== snippet.text
              )
                return "此片段已在其他窗口修改，请重新选择。";
              const problem = insertWritingText(
                snippet.text,
                "片段",
                writingInsertion,
              );
              if (!problem) setWritingInsertion(null);
              return problem;
            }}
          />
        ) : writingInsertion.kind === "documentInfo" &&
          writingInsertion.information ? (
          <DocumentInformationEditor
            target={writingInsertion.information}
            disabled={editUnavailable}
            onClose={closeWritingInsertion}
            onApply={(patch) => {
              if (
                editUnavailable ||
                editor.current !== writingInsertion.editor ||
                editor.current.getText() !== writingInsertion.text
              )
                return "文档已变化，请关闭后重新打开文档信息。";
              const error = editor.current.editDocumentInformation(
                writingInsertion.information!,
                patch,
              );
              if (error) return error;
              setWritingInsertion(null);
              const current = editor.current;
              window.requestAnimationFrame(() => {
                if (editor.current === current) current.focus();
              });
              return null;
            }}
          />
        ) : writingInsertion.kind === "link" && writingInsertion.link ? (
          <LinkEditor
            target={writingInsertion.link}
            clipboardAddress={writingInsertion.clipboardLinkAddress}
            loadHeadings={writingInsertion.editor.readHeadingLinks}
            loadWorkspaceHeadings={loadWorkspaceHeadings}
            workspace={folderWorkspace}
            documentPath={session.path}
            disabled={editUnavailable}
            onClose={closeWritingInsertion}
            onApply={(label, source, remove) => {
              if (
                editUnavailable ||
                editor.current !== writingInsertion.editor ||
                editor.current.getText() !== writingInsertion.text
              )
                return "文档已变化，请关闭后重新打开链接编辑。";
              if (
                !editor.current.editLink(
                  writingInsertion.link!,
                  label,
                  source,
                  remove,
                )
              )
                return "无法修改此处链接，请关闭后重新选择。";
              finishWritingInsertion(editor.current);
              return null;
            }}
            onApplyHeading={async (label, heading, stillWanted, source) => {
              const owner = writingInsertion.editor;
              const isCurrent = () =>
                stillWanted() &&
                editor.current === owner &&
                workspaceRef.current.activeId === writingInsertion.documentId &&
                !busyRef.current;
              if (
                editUnavailable ||
                !isCurrent() ||
                owner.getText() !== writingInsertion.text
              )
                return "文档已变化，请关闭后重新打开链接编辑。";
              const result = await owner.editLinkToHeading(
                writingInsertion.link!,
                label,
                heading,
                isCurrent,
                source,
              );
              if (result === "applied") {
                finishWritingInsertion(owner);
                return null;
              }
              if (result === "missing")
                return "应用链接后找不到所选标题，请重新选择目标。";
              return "无法修改此处链接，请关闭后重新选择。";
            }}
          />
        ) : writingInsertion.kind === "alert" && writingInsertion.alert ? (
          <AlertEditor
            target={writingInsertion.alert}
            disabled={editUnavailable}
            onClose={closeWritingInsertion}
            onApply={(kind) => {
              const current = editor.current;
              if (
                editUnavailable ||
                current !== writingInsertion.editor ||
                workspaceRef.current.activeId !== writingInsertion.documentId ||
                current.getText() !== writingInsertion.text
              ) {
                return "文档已变化，请关闭后重新选择提示块。";
              }
              current.restoreSelection(writingInsertion.selection);
              if (!current.editAlert(kind))
                return "无法修改当前位置的提示块，请重新选择。";
              finishWritingInsertion(current);
              return null;
            }}
          />
        ) : writingInsertion.kind === "footnote" &&
          writingInsertion.footnote ? (
          <FootnoteEditor
            target={writingInsertion.footnote}
            disabled={editUnavailable}
            initiallyReuse={writingInsertion.initiallyReuseFootnote}
            onClose={closeWritingInsertion}
            onApply={(value) => {
              const current = editor.current;
              if (
                editUnavailable ||
                current !== writingInsertion.editor ||
                workspaceRef.current.activeId !== writingInsertion.documentId ||
                current.getText() !== writingInsertion.text
              )
                return "文档已变化，请关闭后重新打开脚注编辑。";
              const target = writingInsertion.footnote!;
              if (value.kind === "reference") {
                if (!current.insertFootnoteReference(target, value.identifier))
                  return "此处无法识别脚注引用，请换一个正文位置。";
              } else if (!current.editFootnote(target, value.content))
                return "无法修改此处脚注，请关闭后重新选择。";
              finishWritingInsertion(current);
              return null;
            }}
          />
        ) : writingInsertion.kind === "codeLanguage" &&
          writingInsertion.codeLanguage ? (
          <CodeFenceLanguage
            target={writingInsertion.codeLanguage}
            disabled={editUnavailable}
            onClose={closeWritingInsertion}
            onApply={(info) => {
              if (
                editUnavailable ||
                editor.current !== writingInsertion.editor ||
                editor.current.getText() !== writingInsertion.text
              )
                return "文档已变化，请关闭后重新设置代码语言。";
              const current = editor.current;
              if (
                !current.editCodeFenceInfo(writingInsertion.codeLanguage!, info)
              )
                return "当前代码块不可修改，请关闭后重新选择。";
              rememberCodeLanguageRef.current(info);
              setWritingInsertion(null);
              window.requestAnimationFrame(() => {
                if (editor.current === current) current.focus();
              });
              return null;
            }}
          />
        ) : writingInsertion.kind === "tableResize" &&
          writingInsertion.tableResize ? (
          <TableResizing
            target={writingInsertion.tableResize}
            disabled={editUnavailable}
            onClose={closeWritingInsertion}
            onApply={(size) => {
              if (
                editUnavailable ||
                editor.current !== writingInsertion.editor ||
                editor.current.getText() !== writingInsertion.text
              )
                return "文档已变化，请关闭后重新调整表格。";
              if (
                !editor.current.resizeTable(writingInsertion.tableResize!, size)
              )
                return "无法调整当前表格，请关闭后重新选择。";
              setWritingInsertion(null);
              const current = editor.current;
              window.requestAnimationFrame(() => {
                if (editor.current === current) current.focus();
              });
              return null;
            }}
          />
        ) : writingInsertion.kind === "formulaEdit" &&
          writingInsertion.formulaEdit ? (
          <SourcePreviewEditor
            format="latex"
            inline={!writingInsertion.formulaEdit.displayMode}
            initialSource={writingInsertion.formulaEdit.source}
            disabled={editUnavailable}
            renderPreview={complexRenderers.katex!}
            onClose={closeWritingInsertion}
            onApply={(source) => {
              const current = editor.current;
              if (
                editUnavailable ||
                current !== writingInsertion.editor ||
                workspaceRef.current.activeId !== writingInsertion.documentId ||
                current.getText() !== writingInsertion.text
              )
                return "文档已变化，请关闭后重新打开公式编辑。";
              if (!current.editFormula(writingInsertion.formulaEdit!, source))
                return "无法保留原公式边界，请检查美元符号或代码围栏。";
              finishWritingInsertion(current);
              return null;
            }}
          />
        ) : writingInsertion.kind === "diagramEdit" &&
          writingInsertion.diagramEdit ? (
          <SourcePreviewEditor
            format="mermaid"
            initialSource={writingInsertion.diagramEdit.source}
            disabled={editUnavailable}
            renderPreview={complexRenderers.mermaid!}
            onClose={closeWritingInsertion}
            onApply={(source) => {
              const current = editor.current;
              if (
                editUnavailable ||
                current !== writingInsertion.editor ||
                workspaceRef.current.activeId !== writingInsertion.documentId ||
                current.getText() !== writingInsertion.text
              )
                return "文档已变化，请关闭后重新打开图表编辑。";
              if (!current.editDiagram(writingInsertion.diagramEdit!, source))
                return "无法保留原图表围栏，请检查源码中的围栏标记。";
              finishWritingInsertion(current);
              return null;
            }}
          />
        ) : writingInsertion.kind === "diagram" ? (
          <DiagramInsertion
            disabled={editUnavailable}
            renderPreview={complexRenderers.mermaid!}
            onClose={closeWritingInsertion}
            onApply={(template) => {
              if (
                editUnavailable ||
                editor.current !== writingInsertion.editor ||
                editor.current.getText() !== writingInsertion.text
              )
                return "文档已变化，请关闭后重新选择插入位置。";
              editor.current.restoreSelection(writingInsertion.selection);
              if (!editor.current.insertDiagram(template))
                return "无法确认此处的完整块边界，请移至普通段落后重试，并确认代码围栏已闭合。";
              setWritingInsertion(null);
              const current = editor.current;
              window.requestAnimationFrame(() => {
                if (editor.current === current) current.focus();
              });
              return null;
            }}
          />
        ) : (
          <TableInsertion
            disabled={editUnavailable}
            onClose={closeWritingInsertion}
            onApply={(size) => {
              if (
                editUnavailable ||
                editor.current !== writingInsertion.editor ||
                editor.current.getText() !== writingInsertion.text
              )
                return "文档已变化，请关闭后重新选择插入位置。";
              editor.current.restoreSelection(writingInsertion.selection);
              if (!editor.current.insertTable(size))
                return "无法插入表格，请检查行列数。";
              setWritingInsertion(null);
              const current = editor.current;
              window.requestAnimationFrame(() => {
                if (editor.current === current) current.focus();
              });
              return null;
            }}
          />
        )
      ) : null}
      {activeImageOperations !== null ? (
        <ImageOperations
          key={`${activeImageOperations.documentId}:${activeImageOperations.target.from}`}
          target={activeImageOperations.target}
          readOnly={session.readOnly}
          busy={busy}
          canImport={documentAdapter !== undefined && session.path !== null}
          canReveal={
            documentAdapter !== undefined &&
            session.path !== null &&
            activeImageOperations.target.source !== null &&
            (!/^(?:[a-z][\w+.-]*:|\/\/)/iu.test(
              activeImageOperations.target.source,
            ) ||
              /^[a-z]:[\\/]/iu.test(activeImageOperations.target.source))
          }
          onClose={() => {
            setImageOperations(null);
            window.requestAnimationFrame(() => editor.current?.focus());
          }}
          onApply={(alt, source, scope, presentation) => {
            if (
              editor.current?.editImage(
                activeImageOperations.target,
                alt,
                source,
                scope,
                presentation,
              )
            ) {
              setImageOperations(null);
              setNotice("已修改图片引用，可撤销。");
              window.requestAnimationFrame(() => editor.current?.focus());
            } else
              setNotice(
                "图片地址或描述无效，或源码已变化；请重新打开图片操作。",
              );
          }}
          onReplace={() => {
            void importFolderImage(activeImageOperations.target);
          }}
          onReveal={() => {
            void revealCurrentImage(activeImageOperations.target);
          }}
          onSource={() => {
            setImageOperations(null);
            editor.current?.revealPosition(activeImageOperations.target.from);
          }}
        />
      ) : null}
      <footer className="statusbar" aria-label="文档状态">
        <span>{session.encoding.toUpperCase()}</span>
        <span>{session.lineEnding === "\r\n" ? "CRLF" : "LF"}</span>
        <span>{session.hasFinalNewline ? "末尾换行" : "无末尾换行"}</span>
        {session.readOnly ? (
          <>
            <span className="statusbar-readonly">只读</span>
            {!standby ? (
              <button
                type="button"
                className="statusbar-action"
                disabled={busy || !recoveryReady}
                onClick={() => createUtf8EditableCopy()}
                title="以 UTF-8 编码在新标签页创建可编辑副本，原只读文件不会被修改"
              >
                创建 UTF-8 副本
              </button>
            ) : null}
          </>
        ) : null}
        <span>修订 {session.currentRevision}</span>
        <span>{editorMode === "hybrid" ? "混合模式" : "源码模式"}</span>
        <span>{settings.lineWrapping ? "自动换行" : "不换行"}</span>
        <span>
          {settings.autoSaveEnabled
            ? `自动保存 ${settings.autoSaveDelaySeconds} 秒`
            : "自动保存关闭"}
        </span>
        {settings.focusMode ? <span>专注模式</span> : null}
        {settings.typewriterMode ? <span>打字机模式</span> : null}
        {statistics ? (
          <span
            className="document-statistics"
            aria-label={`文档统计：${statistics.document.words} 字，${statistics.document.characters} 字符，${statistics.document.lines} 行，约 ${statistics.document.readingTimeMinutes} 分钟`}
          >
            字数 {statistics.document.words}
            <span className="statistics-full">
              {" "}
              · 字符 {statistics.document.characters} · 行{" "}
              {statistics.document.lines} · 约{" "}
              {statistics.document.readingTimeMinutes} 分钟
            </span>
          </span>
        ) : null}
        {statistics?.selection ? (
          <span
            className="selection-statistics"
            aria-label={`选区统计：${statistics.selection.words} 字，${statistics.selection.characters} 字符，${statistics.selection.lines} 行`}
          >
            选中 {statistics.selection.words} 字 ·{" "}
            {statistics.selection.characters}
            字符
          </span>
        ) : null}
        {folderWorkspace !== null ? (
          <button
            type="button"
            className="statusbar-workspace"
            aria-controls="workspace-files"
            aria-pressed={!workspaceFilesHidden}
            title={`${workspaceFilesAction}（${formatShortcut(settings.shortcuts.toggleWorkspaceFiles)}）`}
            onClick={toggleWorkspaceFiles}
          >
            工作区文件
          </button>
        ) : null}
        <button
          type="button"
          className="statusbar-location"
          data-shortcut-action="jumpToLine"
          aria-haspopup="dialog"
          title={formatShortcut(settings.shortcuts.jumpToLine)}
          disabled={busy || !recoveryReady}
          onClick={showLineJump}
        >
          跳转到行
        </button>
      </footer>
    </main>
  );
}
