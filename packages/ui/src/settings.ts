import {
  codeLanguageChoices,
  parseCodeIndentWidth,
  parseCustomWords,
  reusableCodeLanguage,
  type CodeIndentWidth,
} from "@mdeditor/editor-core";
import { getShortcutKey } from "./format-shortcuts.js";
import type { ImageAssetDirectory } from "@mdeditor/document-session";
import {
  defaultToolbarCommands,
  parseToolbarCommands,
  type WritingToolbarCommand,
} from "./editor-toolbar-model.js";
import {
  editorFontSize,
  resolveWritingSpacing,
  resolveWritingWidth,
  type WritingSpacingSettings,
  type WritingWidth,
} from "./writing-view-commands.js";

export type AppTheme = "paper" | "dark" | "system";
export type AutoSaveDelaySeconds = 2 | 5 | 10 | 30;
export type PrintPageSize = "A4" | "Letter";
export type PrintOrientation = "portrait" | "landscape";
export type PrintMargin = "normal" | "narrow" | "wide";
export type ImageExportScale = 1 | 2;
export type SpellcheckLanguage = "en-US" | "en-GB";

export interface PrintLayoutSettings {
  readonly pageSize: PrintPageSize;
  readonly orientation: PrintOrientation;
  readonly margin: PrintMargin;
  readonly pageBreakBetweenTopLevelHeadings: boolean;
  readonly headerTemplate: string;
  readonly footerTemplate: string;
}

export interface ExportPreset {
  readonly name: string;
  readonly printLayout: PrintLayoutSettings;
  readonly imageExportScale: ImageExportScale;
  readonly paginateFlowcharts?: boolean;
}

export const MAXIMUM_EXPORT_PRESETS = 12;
export const MAXIMUM_EXPORT_PRESET_NAME_CHARACTERS = 32;

export const MAXIMUM_PRINT_TEMPLATE_CHARACTERS = 200;

export const SHORTCUT_ACTIONS = [
  "newDocument",
  "openDocument",
  "quickOpen",
  "workspaceSearch",
  "jumpToLine",
  "toggleWorkspaceFiles",
  "reopenClosedFile",
  "closeDocument",
  "saveDocument",
  "saveDocumentAs",
  "toggleMode",
  "toggleOutline",
  "commandPalette",
  "copyMarkdown",
] as const;

export type ShortcutAction = (typeof SHORTCUT_ACTIONS)[number];
export type AppShortcuts = Readonly<Record<ShortcutAction, string>>;

export const SUPPORTED_SHORTCUTS = [
  "Mod-/",
  "Mod-n",
  "Mod-o",
  "Mod-p",
  "Mod-s",
  "Mod-m",
  "Mod-Shift-n",
  "Mod-Shift-o",
  "Mod-Shift-f",
  "Mod-Shift-l",
  "Mod-Alt-l",
  "Mod-Alt-g",
  "Mod-Shift-s",
  "Mod-Shift-m",
  "Mod-Alt-n",
  "Mod-Alt-o",
  "Mod-Alt-s",
  "Mod-Alt-m",
  "Mod-Shift-p",
  "Mod-Alt-p",
  "Mod-Shift-c",
  "Mod-Shift-t",
  "Mod-Alt-t",
  "Mod-w",
  "Mod-Alt-w",
  "Mod-Alt-c",
] as const;

export const DEFAULT_SHORTCUTS: AppShortcuts = {
  newDocument: "Mod-n",
  openDocument: "Mod-o",
  quickOpen: "Mod-p",
  workspaceSearch: "Mod-Shift-f",
  jumpToLine: "Mod-Alt-g",
  toggleWorkspaceFiles: "Mod-Shift-l",
  reopenClosedFile: "Mod-Shift-t",
  closeDocument: "Mod-w",
  saveDocument: "Mod-s",
  saveDocumentAs: "Mod-Shift-s",
  toggleMode: "Mod-/",
  toggleOutline: "Mod-Shift-o",
  commandPalette: "Mod-Shift-p",
  copyMarkdown: "Mod-Shift-c",
};

export interface AppSettings extends WritingSpacingSettings {
  readonly toolbarCommands: readonly WritingToolbarCommand[];
  readonly toolbarPosition: "top" | "bottom";
  readonly writingWidth: WritingWidth;
  readonly outlineDisplay: "tree" | "flat";
  readonly fontSize: number;
  readonly lineWrapping: boolean;
  readonly showWhitespace: boolean;
  readonly codeLineNumbers: boolean;
  readonly wrapPreviewCode: boolean;
  readonly defaultCodeLanguage: string;
  readonly lastCodeLanguage: string;
  readonly applyCodeLanguageToTypedFences: boolean;
  readonly autoIndentCodeOnShiftTab: boolean;
  readonly codeIndentWidth: CodeIndentWidth | null;
  readonly preserveSoftLineBreaks: boolean;
  readonly preserveConsecutiveSpaces: boolean;
  readonly scriptDelimiters: boolean;
  readonly focusMode: boolean;
  readonly typewriterMode: boolean;
  readonly markdownAutoPair: boolean;
  readonly emojiSuggestions: boolean;
  readonly copyMarkdownAsPlainText: boolean;
  readonly spellcheckEnabled: boolean;
  readonly spellcheckLanguage: SpellcheckLanguage;
  readonly customWords: Readonly<Record<SpellcheckLanguage, readonly string[]>>;
  readonly synchronizedScrolling: boolean;
  readonly autoSaveEnabled: boolean;
  readonly restoreSessionEnabled: boolean;
  readonly autoSaveDelaySeconds: AutoSaveDelaySeconds;
  readonly printLayout: PrintLayoutSettings;
  readonly imageExportScale: ImageExportScale;
  readonly paginateFlowcharts: boolean;
  readonly imageAssetDirectory: ImageAssetDirectory;
  readonly exportPresets: readonly ExportPreset[];
  readonly theme: AppTheme;
  readonly documentThemeId: string | null;
  readonly trustedDocumentCssEnabled: boolean;
  readonly shortcuts: AppShortcuts;
}

export const DEFAULT_SETTINGS: AppSettings = {
  toolbarCommands: defaultToolbarCommands,
  toolbarPosition: "top",
  writingWidth: "standard",
  writingLineSpacing: "standard",
  writingParagraphSpacing: "standard",
  outlineDisplay: "tree",
  paginateFlowcharts: false,
  fontSize: editorFontSize.standard,
  lineWrapping: true,
  showWhitespace: false,
  codeLineNumbers: false,
  wrapPreviewCode: false,
  defaultCodeLanguage: "",
  lastCodeLanguage: "",
  applyCodeLanguageToTypedFences: false,
  autoIndentCodeOnShiftTab: false,
  codeIndentWidth: null,
  preserveSoftLineBreaks: false,
  preserveConsecutiveSpaces: false,
  scriptDelimiters: false,
  focusMode: false,
  typewriterMode: false,
  markdownAutoPair: true,
  emojiSuggestions: true,
  copyMarkdownAsPlainText: false,
  spellcheckEnabled: false,
  spellcheckLanguage: "en-US",
  customWords: { "en-US": [], "en-GB": [] },
  synchronizedScrolling: true,
  autoSaveEnabled: false,
  restoreSessionEnabled: true,
  autoSaveDelaySeconds: 5,
  printLayout: {
    pageSize: "A4",
    orientation: "portrait",
    margin: "normal",
    pageBreakBetweenTopLevelHeadings: false,
    headerTemplate: "",
    footerTemplate: "",
  },
  imageExportScale: 2,
  imageAssetDirectory: "workspace-assets",
  exportPresets: [],
  theme: "system",
  documentThemeId: null,
  trustedDocumentCssEnabled: false,
  shortcuts: DEFAULT_SHORTCUTS,
};

const SETTINGS_KEY = "mdeditor.settings.v2";
const LEGACY_SETTINGS_KEY = "mdeditor.settings.v1";

export function preferredCodeLanguage(settings: AppSettings): string {
  return settings.defaultCodeLanguage === "last-used"
    ? settings.lastCodeLanguage
    : settings.defaultCodeLanguage;
}

function isSupportedShortcut(value: unknown): value is string {
  return (
    typeof value === "string" &&
    (SUPPORTED_SHORTCUTS as readonly string[]).includes(value)
  );
}

function parseShortcuts(value: unknown): AppShortcuts {
  if (typeof value !== "object" || value === null) return DEFAULT_SHORTCUTS;
  const candidate = value as Record<string, unknown>;
  const result: Record<ShortcutAction, string> = { ...DEFAULT_SHORTCUTS };

  for (const action of SHORTCUT_ACTIONS) {
    const shortcut = candidate[action];
    if (!isSupportedShortcut(shortcut)) continue;
    const conflicts = SHORTCUT_ACTIONS.some(
      (other) => other !== action && result[other] === shortcut,
    );
    if (!conflicts) result[action] = shortcut;
  }
  return result;
}

function parsePrintTemplate(value: unknown): string {
  return typeof value === "string" &&
    value.length <= MAXIMUM_PRINT_TEMPLATE_CHARACTERS &&
    ![...value].some((character) => {
      const codePoint = character.codePointAt(0) ?? 0;
      return codePoint <= 0x1f || codePoint === 0x7f;
    })
    ? value
    : "";
}

export function normalizeExportPresetName(value: string): string | null {
  const name = value.trim();
  return name !== "" &&
    name.length <= MAXIMUM_EXPORT_PRESET_NAME_CHARACTERS &&
    ![...name].some((character) => {
      const point = character.codePointAt(0) ?? 0;
      return point < 32 || point === 127;
    })
    ? name
    : null;
}

function parseExportPresets(value: unknown): readonly ExportPreset[] {
  if (!Array.isArray(value)) return [];
  const presets: ExportPreset[] = [];
  const names = new Set<string>();
  for (const item of value.slice(0, 64)) {
    if (typeof item !== "object" || item === null) continue;
    const candidate = item as Record<string, unknown>;
    if (typeof candidate.name !== "string") continue;
    const name = normalizeExportPresetName(candidate.name);
    if (name === null || names.has(name.toLocaleLowerCase())) continue;
    // Parse only the configuration fields; nested profile arrays cannot recurse.
    const configuration = parseAppSettings(
      JSON.stringify({
        printLayout: candidate.printLayout,
        imageExportScale: candidate.imageExportScale,
        paginateFlowcharts: candidate.paginateFlowcharts,
      }),
    );
    names.add(name.toLocaleLowerCase());
    presets.push({
      name,
      printLayout: configuration.printLayout,
      imageExportScale: configuration.imageExportScale,
      ...(configuration.paginateFlowcharts ? { paginateFlowcharts: true } : {}),
    });
    if (presets.length === MAXIMUM_EXPORT_PRESETS) break;
  }
  return presets;
}

export function parseAppSettings(serialized: string | null): AppSettings {
  if (serialized === null) return DEFAULT_SETTINGS;

  try {
    const value = JSON.parse(serialized) as Record<string, unknown>;
    return {
      toolbarCommands: parseToolbarCommands(value.toolbarCommands),
      toolbarPosition: value.toolbarPosition === "bottom" ? "bottom" : "top",
      writingWidth: resolveWritingWidth(value.writingWidth).id,
      writingLineSpacing: resolveWritingSpacing(value.writingLineSpacing),
      writingParagraphSpacing: resolveWritingSpacing(
        value.writingParagraphSpacing,
      ),
      outlineDisplay: value.outlineDisplay === "flat" ? "flat" : "tree",
      paginateFlowcharts: value.paginateFlowcharts === true,
      fontSize:
        Number.isInteger(value.fontSize) &&
        Number(value.fontSize) >= editorFontSize.min &&
        Number(value.fontSize) <= editorFontSize.max
          ? Number(value.fontSize)
          : DEFAULT_SETTINGS.fontSize,
      lineWrapping:
        typeof value.lineWrapping === "boolean"
          ? value.lineWrapping
          : DEFAULT_SETTINGS.lineWrapping,
      showWhitespace: value.showWhitespace === true,
      codeLineNumbers: value.codeLineNumbers === true,
      wrapPreviewCode: value.wrapPreviewCode === true,
      defaultCodeLanguage:
        value.defaultCodeLanguage === "last-used" ||
        (typeof value.defaultCodeLanguage === "string" &&
          codeLanguageChoices.some(
            ({ id }) => id === value.defaultCodeLanguage,
          ))
          ? value.defaultCodeLanguage
          : "",
      lastCodeLanguage: reusableCodeLanguage(value.lastCodeLanguage),
      applyCodeLanguageToTypedFences:
        value.applyCodeLanguageToTypedFences === true,
      autoIndentCodeOnShiftTab: value.autoIndentCodeOnShiftTab === true,
      codeIndentWidth: parseCodeIndentWidth(value.codeIndentWidth),
      preserveSoftLineBreaks:
        typeof value.preserveSoftLineBreaks === "boolean"
          ? value.preserveSoftLineBreaks
          : DEFAULT_SETTINGS.preserveSoftLineBreaks,
      preserveConsecutiveSpaces:
        typeof value.preserveConsecutiveSpaces === "boolean"
          ? value.preserveConsecutiveSpaces
          : DEFAULT_SETTINGS.preserveConsecutiveSpaces,
      scriptDelimiters: value.scriptDelimiters === true,
      focusMode:
        typeof value.focusMode === "boolean"
          ? value.focusMode
          : DEFAULT_SETTINGS.focusMode,
      typewriterMode:
        typeof value.typewriterMode === "boolean"
          ? value.typewriterMode
          : DEFAULT_SETTINGS.typewriterMode,
      markdownAutoPair:
        typeof value.markdownAutoPair === "boolean"
          ? value.markdownAutoPair
          : DEFAULT_SETTINGS.markdownAutoPair,
      emojiSuggestions: value.emojiSuggestions !== false,
      copyMarkdownAsPlainText:
        typeof value.copyMarkdownAsPlainText === "boolean"
          ? value.copyMarkdownAsPlainText
          : DEFAULT_SETTINGS.copyMarkdownAsPlainText,
      spellcheckEnabled:
        typeof value.spellcheckEnabled === "boolean"
          ? value.spellcheckEnabled
          : DEFAULT_SETTINGS.spellcheckEnabled,
      spellcheckLanguage:
        value.spellcheckLanguage === "en-GB" ? "en-GB" : "en-US",
      customWords: {
        "en-US": parseCustomWords(
          (value.customWords as Record<string, unknown> | undefined)?.["en-US"],
        ),
        "en-GB": parseCustomWords(
          (value.customWords as Record<string, unknown> | undefined)?.["en-GB"],
        ),
      },
      synchronizedScrolling:
        typeof value.synchronizedScrolling === "boolean"
          ? value.synchronizedScrolling
          : true,
      autoSaveEnabled:
        typeof value.autoSaveEnabled === "boolean"
          ? value.autoSaveEnabled
          : DEFAULT_SETTINGS.autoSaveEnabled,
      restoreSessionEnabled:
        typeof value.restoreSessionEnabled === "boolean"
          ? value.restoreSessionEnabled
          : DEFAULT_SETTINGS.restoreSessionEnabled,
      autoSaveDelaySeconds: ([2, 5, 10, 30] as const).includes(
        value.autoSaveDelaySeconds as AutoSaveDelaySeconds,
      )
        ? (value.autoSaveDelaySeconds as AutoSaveDelaySeconds)
        : DEFAULT_SETTINGS.autoSaveDelaySeconds,
      printLayout: {
        pageSize:
          (value.printLayout as Record<string, unknown> | undefined)
            ?.pageSize === "Letter"
            ? "Letter"
            : "A4",
        orientation:
          (value.printLayout as Record<string, unknown> | undefined)
            ?.orientation === "landscape"
            ? "landscape"
            : "portrait",
        margin: (["normal", "narrow", "wide"] as const).includes(
          (value.printLayout as Record<string, unknown> | undefined)
            ?.margin as PrintMargin,
        )
          ? ((value.printLayout as Record<string, unknown>)
              .margin as PrintMargin)
          : DEFAULT_SETTINGS.printLayout.margin,
        pageBreakBetweenTopLevelHeadings:
          typeof (value.printLayout as Record<string, unknown> | undefined)
            ?.pageBreakBetweenTopLevelHeadings === "boolean"
            ? ((value.printLayout as Record<string, unknown>)
                .pageBreakBetweenTopLevelHeadings as boolean)
            : DEFAULT_SETTINGS.printLayout.pageBreakBetweenTopLevelHeadings,
        headerTemplate: parsePrintTemplate(
          (value.printLayout as Record<string, unknown> | undefined)
            ?.headerTemplate,
        ),
        footerTemplate: parsePrintTemplate(
          (value.printLayout as Record<string, unknown> | undefined)
            ?.footerTemplate,
        ),
      },
      imageExportScale:
        value.imageExportScale === 1 || value.imageExportScale === 2
          ? value.imageExportScale
          : DEFAULT_SETTINGS.imageExportScale,
      imageAssetDirectory:
        value.imageAssetDirectory === "document-assets" ||
        value.imageAssetDirectory === "document-stem"
          ? value.imageAssetDirectory
          : DEFAULT_SETTINGS.imageAssetDirectory,
      exportPresets: parseExportPresets(value.exportPresets),
      theme:
        value.theme === "paper" ||
        value.theme === "dark" ||
        value.theme === "system"
          ? value.theme
          : DEFAULT_SETTINGS.theme,
      documentThemeId:
        typeof value.documentThemeId === "string" &&
        /^theme-[a-f0-9]{8}$/u.test(value.documentThemeId)
          ? value.documentThemeId
          : null,
      trustedDocumentCssEnabled:
        typeof value.trustedDocumentCssEnabled === "boolean"
          ? value.trustedDocumentCssEnabled
          : DEFAULT_SETTINGS.trustedDocumentCssEnabled,
      shortcuts: parseShortcuts(value.shortcuts),
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function hasShortcutConflict(
  shortcuts: AppShortcuts,
  action: ShortcutAction,
  shortcut: string,
): boolean {
  return SHORTCUT_ACTIONS.some(
    (candidate) => candidate !== action && shortcuts[candidate] === shortcut,
  );
}

export interface ShortcutKeyboardEvent {
  readonly key: string;
  readonly code?: string;
  readonly altKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
}

export function matchShortcut(
  event: ShortcutKeyboardEvent,
  shortcuts: AppShortcuts,
  platform?: string,
): ShortcutAction | null {
  const key = getShortcutKey(event, platform);
  return (
    SHORTCUT_ACTIONS.find((action) => {
      const parts = shortcuts[action].split("-");
      const expectedKey = parts.at(-1)?.toLocaleLowerCase("en-US");
      return (
        expectedKey === key &&
        (event.ctrlKey || event.metaKey) === parts.includes("Mod") &&
        event.shiftKey === parts.includes("Shift") &&
        event.altKey === parts.includes("Alt")
      );
    }) ?? null
  );
}

export function formatShortcut(shortcut: string): string {
  return shortcut.replace("Mod", "Ctrl/⌘").replaceAll("-", "+").toUpperCase();
}

export function loadAppSettings(): AppSettings {
  try {
    const current = globalThis.localStorage?.getItem(SETTINGS_KEY);
    if (current !== null && current !== undefined) {
      return parseAppSettings(current);
    }
    const legacy = globalThis.localStorage?.getItem(LEGACY_SETTINGS_KEY);
    if (legacy !== null && legacy !== undefined) {
      return { ...parseAppSettings(legacy), lineWrapping: true };
    }
    return DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveAppSettings(settings: AppSettings): void {
  try {
    globalThis.localStorage?.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Settings persistence is best effort; editing must remain available.
  }
}
