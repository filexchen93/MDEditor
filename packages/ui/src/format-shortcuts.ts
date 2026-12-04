import type { MarkdownFormatCommand } from "@mdeditor/editor-core";

export type WritingShortcutCommand = Extract<
  MarkdownFormatCommand,
  | "inlineCode"
  | "codeBlock"
  | "blockquote"
  | "strikethrough"
  | "orderedList"
  | "bulletList"
  | "table"
  | "mathBlock"
  | "hardBreak"
  | "underline"
  | "image"
  | "promoteHeading"
  | "demoteHeading"
>;

const runtimePlatform =
  typeof navigator === "undefined" ? "" : navigator.platform;
const applePlatform = (platform: string) =>
  /Mac|iPhone|iPad|iPod/u.test(platform);

export function getWritingShortcutLabels(
  platform = runtimePlatform,
): Readonly<Record<WritingShortcutCommand, string>> {
  return {
    inlineCode: "Ctrl/⌘ Shift `",
    codeBlock: applePlatform(platform) ? "⌘ Alt C" : "Ctrl/⌘ Shift K",
    blockquote: applePlatform(platform) ? "⌘ Alt Q" : "Ctrl Shift Q",
    strikethrough: applePlatform(platform) ? "Ctrl Shift `" : "Alt Shift 5",
    orderedList: applePlatform(platform) ? "⌘ Alt O" : "Ctrl Shift [",
    bulletList: applePlatform(platform) ? "⌘ Alt U" : "Ctrl Shift ]",
    table: applePlatform(platform) ? "⌘ Alt T" : "Ctrl T",
    mathBlock: applePlatform(platform) ? "⌘ Alt B" : "Ctrl Shift M",
    hardBreak: applePlatform(platform) ? "⌘ Shift Enter" : "Ctrl Shift Enter",
    underline: "Ctrl/⌘ U",
    image: applePlatform(platform) ? "⌘ Ctrl I" : "Ctrl Shift I",
    promoteHeading: "Ctrl/⌘ =",
    demoteHeading: "Ctrl/⌘ -",
  };
}

export const writingShortcutLabels = getWritingShortcutLabels();

export function getCodeBlockShortcut(
  reservedShortcuts: readonly string[] = [],
  platform = runtimePlatform,
): string | undefined {
  if (applePlatform(platform) && !reservedShortcuts.includes("Mod-Alt-c"))
    return "⌘ Alt C";
  // Keep the existing chord usable when the platform chord is assigned to
  // an application action, and advertise only a chord that can actually run.
  if (!reservedShortcuts.includes("Mod-Shift-k"))
    return applePlatform(platform) ? "⌘ Shift K" : "Ctrl/⌘ Shift K";
  return undefined;
}

export function getCodeBlockShortcutAliases(
  reservedShortcuts: readonly string[] = [],
  platform = runtimePlatform,
): readonly string[] {
  return applePlatform(platform) &&
    !reservedShortcuts.includes("Mod-Alt-c") &&
    !reservedShortcuts.includes("Mod-Shift-k")
    ? ["⌘ Shift K"]
    : [];
}

export function getShortcutKey(
  event: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey"> & {
    readonly code?: string;
  },
  platform = runtimePlatform,
): string {
  const key = event.key.toLocaleLowerCase("en-US");
  if (
    event.metaKey &&
    event.altKey &&
    !event.ctrlKey &&
    !/^[a-z]$/u.test(key) &&
    /^Key[A-Z]$/u.test(event.code ?? "") &&
    applePlatform(platform)
  )
    return event.code!.slice(3).toLocaleLowerCase("en-US");
  return key;
}

export function isListShortcutAvailable(
  command: "orderedList" | "bulletList",
  reservedShortcuts: readonly string[] = [],
  platform = runtimePlatform,
): boolean {
  const chord = applePlatform(platform)
    ? command === "orderedList"
      ? "Mod-Alt-o"
      : "Mod-Alt-u"
    : command === "orderedList"
      ? "Mod-Shift-["
      : "Mod-Shift-]";
  return !reservedShortcuts.includes(chord);
}

export function isInsertionShortcutAvailable(
  command: "table" | "mathBlock",
  reservedShortcuts: readonly string[] = [],
  platform = runtimePlatform,
): boolean {
  const chord = applePlatform(platform)
    ? command === "table"
      ? "Mod-Alt-t"
      : "Mod-Alt-b"
    : command === "table"
      ? "Mod-t"
      : "Mod-Shift-m";
  return !reservedShortcuts.includes(chord);
}

export function isHeadingShortcutAvailable(
  command: "promoteHeading" | "demoteHeading",
  reservedShortcuts: readonly string[] = [],
): boolean {
  return !reservedShortcuts.includes(
    command === "promoteHeading" ? "Mod-=" : "Mod--",
  );
}

export function matchWritingShortcut(
  event: Pick<
    KeyboardEvent,
    "key" | "code" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey"
  >,
  platform = runtimePlatform,
  reservedShortcuts: readonly string[] = [],
): WritingShortcutCommand | null {
  if (event.key.toLocaleLowerCase("en-US") === "i" && !event.altKey) {
    const image = applePlatform(platform)
      ? event.metaKey && event.ctrlKey && !event.shiftKey
      : event.ctrlKey && event.shiftKey && !event.metaKey;
    if (image) return "image";
  }
  if (event.shiftKey && !event.metaKey) {
    if (
      !event.ctrlKey &&
      event.altKey &&
      (event.code === "Digit5" || event.key === "5" || event.key === "%") &&
      !applePlatform(platform)
    )
      return "strikethrough";
    if (
      event.ctrlKey &&
      !event.altKey &&
      (event.code === "Backquote" || event.key === "`" || event.key === "~") &&
      applePlatform(platform)
    )
      return "strikethrough";
  }
  if (event.ctrlKey === event.metaKey) return null;
  const key = getShortcutKey(event, platform);
  if (
    key === "enter" &&
    event.shiftKey &&
    !event.altKey &&
    (applePlatform(platform) ? event.metaKey : event.ctrlKey)
  )
    return "hardBreak";
  if (
    applePlatform(platform) &&
    event.metaKey &&
    event.altKey &&
    !event.shiftKey &&
    key === "c"
  )
    return reservedShortcuts.includes("Mod-Alt-c") ? null : "codeBlock";
  if (
    !event.shiftKey &&
    !event.altKey &&
    (applePlatform(platform) ? event.metaKey : event.ctrlKey)
  ) {
    const heading =
      key === "=" ? "promoteHeading" : key === "-" ? "demoteHeading" : null;
    if (heading !== null)
      return isHeadingShortcutAvailable(heading, reservedShortcuts)
        ? heading
        : null;
  }
  if (
    !event.shiftKey &&
    !event.altKey &&
    key === "u" &&
    (applePlatform(platform) ? event.metaKey : event.ctrlKey)
  )
    return "underline";
  const insertion = applePlatform(platform)
    ? event.metaKey && event.altKey && !event.shiftKey
      ? key === "t"
        ? "table"
        : key === "b"
          ? "mathBlock"
          : null
      : null
    : event.ctrlKey && !event.altKey
      ? key === "t" && !event.shiftKey
        ? "table"
        : key === "m" && event.shiftKey
          ? "mathBlock"
          : null
      : null;
  if (insertion !== null)
    return isInsertionShortcutAvailable(insertion, reservedShortcuts, platform)
      ? insertion
      : null;
  let list: "orderedList" | "bulletList" | null = null;
  if (applePlatform(platform)) {
    if (event.metaKey && event.altKey && !event.shiftKey)
      list = key === "o" ? "orderedList" : key === "u" ? "bulletList" : null;
  } else if (event.ctrlKey && event.shiftKey && !event.altKey) {
    if (event.code === "BracketLeft" || key === "[" || key === "{")
      list = "orderedList";
    if (event.code === "BracketRight" || key === "]" || key === "}")
      list = "bulletList";
  }
  if (list !== null)
    return isListShortcutAvailable(list, reservedShortcuts, platform)
      ? list
      : null;
  if (key === "q" || event.code === "KeyQ") {
    const quote = applePlatform(platform)
      ? event.metaKey && event.altKey && !event.shiftKey
      : event.ctrlKey && event.shiftKey && !event.altKey;
    return quote ? "blockquote" : null;
  }
  if (!event.shiftKey || event.altKey) return null;
  if (key === "`" || key === "~" || event.code === "Backquote")
    return "inlineCode";
  if (key === "k")
    return reservedShortcuts.includes("Mod-Shift-k") ? null : "codeBlock";
  return null;
}
