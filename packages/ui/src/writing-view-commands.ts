import type { AppCommand } from "./command-model.js";

export const writingWidthPresets = [
  { id: "narrow", label: "窄栏", width: 640, keywords: "narrow compact" },
  {
    id: "standard",
    label: "标准",
    width: 820,
    keywords: "standard default 恢复默认",
  },
  { id: "wide", label: "宽栏", width: 1120, keywords: "wide expanded" },
  {
    id: "fill",
    label: "撑满",
    width: "fill",
    keywords: "full fill fluid 自适应 全宽",
  },
] as const;
export type WritingWidth = (typeof writingWidthPresets)[number]["id"];

export function resolveWritingWidth(value: unknown) {
  return (
    writingWidthPresets.find(({ id }) => id === value) ?? writingWidthPresets[1]
  );
}

export function createWritingWidthCommands(
  choose: (width: WritingWidth) => void,
): readonly AppCommand[] {
  return writingWidthPresets.map(({ id, label, keywords }) => ({
    id: `view-writing-width-${id}`,
    label: `视图：写作区宽度（${label}）`,
    keywords: `writing area width editor 宽度 正文 ${keywords}`,
    run: () => choose(id),
  }));
}

export const writingSpacingPresets = [
  { id: "compact", label: "紧凑" },
  { id: "standard", label: "标准" },
  { id: "relaxed", label: "宽松" },
] as const;

export type WritingSpacing = (typeof writingSpacingPresets)[number]["id"];

export const writingSpacingFields = [
  {
    id: "writingLineSpacing",
    label: "行距",
    keywords: "line height line spacing",
  },
  {
    id: "writingParagraphSpacing",
    label: "段间距",
    keywords: "paragraph spacing 段落间距",
  },
] as const;

export type WritingSpacingField = (typeof writingSpacingFields)[number]["id"];
export type WritingSpacingSettings = Readonly<
  Record<WritingSpacingField, WritingSpacing>
>;

export const writingLineHeights: Readonly<
  Record<WritingSpacing, number | null>
> = {
  compact: 1.4,
  standard: null,
  relaxed: 2.1,
};

export const writingParagraphGaps = {
  compact: { editor: 1, preview: 0.45 },
  standard: { editor: null, preview: null },
  relaxed: { editor: 2.8, preview: 1.65 },
} as const;

export function resolveWritingSpacing(value: unknown): WritingSpacing {
  return writingSpacingPresets.find(({ id }) => id === value)?.id ?? "standard";
}

export function createWritingSpacingCommands(
  choose: (field: WritingSpacingField, spacing: WritingSpacing) => void,
): readonly AppCommand[] {
  return writingSpacingFields.flatMap(({ id: field, label, keywords }) =>
    writingSpacingPresets.map(({ id, label: preset }) => ({
      id: `view-${field}-${id}`,
      label: `视图：${label}（${preset}）`,
      keywords: `${keywords} ${id} ${preset}`,
      run: () => choose(field, id),
    })),
  );
}

const runtimePlatform =
  typeof navigator === "undefined" ? "" : navigator.platform;

export const editorFontSize = { min: 12, standard: 16, max: 24 } as const;

export const writingFontActions = [
  {
    id: "decrease",
    label: "缩小字号",
    key: "-",
    code: "Minus",
    symbol: "−",
    keywords: "zoom out smaller font",
  },
  {
    id: "reset",
    label: "恢复默认字号",
    key: "0",
    code: "Digit0",
    symbol: "",
    keywords: "reset actual size default font",
  },
  {
    id: "increase",
    label: "放大字号",
    key: "=",
    code: "Equal",
    symbol: "+",
    keywords: "zoom in larger font",
  },
] as const;
export type WritingFontAction = (typeof writingFontActions)[number]["id"];

export function writingFontShortcut(key: string, platform = runtimePlatform) {
  return `${/Mac|iPhone|iPad|iPod/u.test(platform) ? "⌘" : "Ctrl"} Shift ${key}`;
}

export function matchWritingFontShortcut(
  event: Pick<
    KeyboardEvent,
    "key" | "code" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey"
  >,
  platform = runtimePlatform,
): WritingFontAction | null {
  const apple = /Mac|iPhone|iPad|iPod/u.test(platform);
  if (
    event.altKey ||
    !event.shiftKey ||
    (apple ? !event.metaKey || event.ctrlKey : !event.ctrlKey || event.metaKey)
  )
    return null;
  const key =
    event.key === "+"
      ? "="
      : event.key === "_"
        ? "-"
        : event.key === ")"
          ? "0"
          : event.key;
  return (
    writingFontActions.find(
      (action) => action.key === key || action.code === event.code,
    )?.id ?? null
  );
}

export function nextWritingFontSize(size: number, action: WritingFontAction) {
  if (action === "reset") return editorFontSize.standard;
  return Math.min(
    editorFontSize.max,
    Math.max(editorFontSize.min, size + (action === "increase" ? 1 : -1)),
  );
}

export function createWritingFontCommands(
  size: number,
  adjust: (action: WritingFontAction) => void,
): readonly AppCommand[] {
  return writingFontActions.map(({ id, label, key, keywords }) => ({
    id: `view-font-${id}`,
    label: `视图：${label}`,
    keywords: `编辑字号 字体大小 ${keywords}`,
    shortcut: writingFontShortcut(key),
    disabled: nextWritingFontSize(size, id) === size,
    run: () => adjust(id),
  }));
}

export function matchSelectionRevealShortcut(
  event: Pick<
    KeyboardEvent,
    "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey"
  >,
  platform = runtimePlatform,
): boolean {
  const apple = /Mac|iPhone|iPad|iPod/u.test(platform);
  return (
    event.key.toLowerCase() === "j" &&
    !event.altKey &&
    !event.shiftKey &&
    (apple ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey)
  );
}

export const headingNavigationActions = [
  {
    direction: -1,
    id: "previous",
    label: "上一标题",
    key: "PageUp",
    keywords: "previous heading section 上一个标题 上一节",
  },
  {
    direction: 1,
    id: "next",
    label: "下一标题",
    key: "PageDown",
    keywords: "next heading section 下一个标题 下一节",
  },
] as const;

export function matchHeadingNavigationShortcut(
  event: Pick<
    KeyboardEvent,
    "key" | "altKey" | "ctrlKey" | "metaKey" | "shiftKey"
  >,
) {
  if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
    return null;
  return (
    headingNavigationActions.find(({ key }) => key === event.key)?.direction ??
    null
  );
}

export const writingViewActions = [
  {
    mode: "focusMode",
    label: "专注模式",
    buttonLabel: "专注",
    shortcut: "F8",
    keywords: "focus focusMode distraction 当前段落 淡化",
  },
  {
    mode: "typewriterMode",
    label: "打字机模式",
    buttonLabel: "打字机",
    shortcut: "F9",
    keywords: "typewriter typewriterMode 光标 居中 滚动",
  },
  {
    mode: "codeLineNumbers",
    label: "代码块行号",
    buttonLabel: "代码块行号",
    shortcut: undefined,
    keywords: "code block gutter line numbers 代码块编号 代码行号",
  },
] as const;
export type WritingViewMode = (typeof writingViewActions)[number]["mode"];

export const writingWhitespaceActions = [
  {
    mode: "showWhitespace",
    label: "空白标记",
    keywords: "显示 隐藏 空格 制表符 行尾 tab invisibles whitespace",
  },
  {
    mode: "preserveSoftLineBreaks",
    label: "保留段内换行（预览和导出）",
    keywords: "保留软换行 单个换行 preserve soft line breaks",
  },
  {
    mode: "preserveConsecutiveSpaces",
    label: "保留连续空格（预览和导出）",
    keywords: "连续空白 多个空格 preserve consecutive spaces",
  },
] as const;
export type WritingWhitespaceMode =
  (typeof writingWhitespaceActions)[number]["mode"];

export function matchWritingViewShortcut(
  event: Pick<
    KeyboardEvent,
    "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey"
  >,
): WritingViewMode | null {
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey)
    return null;
  return event.key === "F8"
    ? "focusMode"
    : event.key === "F9"
      ? "typewriterMode"
      : null;
}

export function createWritingViewCommands(
  onToggle: (mode: WritingViewMode) => void,
  modes: Readonly<Record<WritingViewMode, boolean>>,
): readonly AppCommand[] {
  return writingViewActions.map((action) => ({
    id: "view-" + action.mode,
    label: `视图：${modes[action.mode] ? "关闭" : "开启"}${action.label}`,
    keywords: action.keywords,
    shortcut: action.shortcut,
    run: () => onToggle(action.mode),
  }));
}
