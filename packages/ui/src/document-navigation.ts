const runtimePlatform =
  typeof navigator === "undefined" ? "" : navigator.platform;
const applePlatform = (platform: string) =>
  /Mac|iPhone|iPad|iPod/u.test(platform);

export function matchDocumentNavigationShortcut(
  event: Pick<
    KeyboardEvent,
    "key" | "code" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey"
  >,
  platform = runtimePlatform,
): -1 | 1 | null {
  if (event.altKey) return null;
  if (event.ctrlKey && !event.metaKey && event.key === "Tab")
    return event.shiftKey ? -1 : 1;
  // Shift+Command+Backquote belongs to inline code. Command+Tab belongs to
  // the system app switcher; neither may be captured as document navigation.
  if (
    applePlatform(platform) &&
    event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    (event.key === "`" || event.code === "Backquote")
  )
    return 1;
  return null;
}

export function getDocumentNavigationShortcutLabels(
  platform = runtimePlatform,
) {
  return {
    next: applePlatform(platform) ? "⌘ `" : "Ctrl Tab",
    nextAliases: applePlatform(platform) ? ["Ctrl Tab"] : [],
    previous: "Ctrl Shift Tab",
  } as const;
}

export type DocumentFindDirection = "next" | "previous";

export function getDocumentBoundaryShortcutLabels(platform = runtimePlatform) {
  return applePlatform(platform)
    ? { start: "⌘ ↑", end: "⌘ ↓" }
    : { start: "Ctrl Home", end: "Ctrl End" };
}

export function matchDocumentFindShortcut(
  event: Pick<
    KeyboardEvent,
    "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey"
  >,
  platform = runtimePlatform,
): DocumentFindDirection | null {
  if (event.altKey) return null;
  if (event.ctrlKey || event.metaKey) {
    if (
      event.ctrlKey === event.metaKey ||
      event.key.toLowerCase() !== "g" ||
      (applePlatform(platform) ? !event.metaKey : !event.ctrlKey)
    )
      return null;
  } else if (event.key !== "F3") return null;
  return event.shiftKey ? "previous" : "next";
}

export function getDocumentFindShortcutLabels(platform = runtimePlatform) {
  return applePlatform(platform)
    ? {
        next: { shortcut: "⌘ G", aliases: ["F3"], aria: "Meta+G F3" },
        previous: {
          shortcut: "⌘ Shift G",
          aliases: ["Shift F3"],
          aria: "Meta+Shift+G Shift+F3",
        },
      }
    : {
        next: { shortcut: "F3", aliases: ["Ctrl G"], aria: "F3 Control+G" },
        previous: {
          shortcut: "Shift F3",
          aliases: ["Ctrl Shift G"],
          aria: "Shift+F3 Control+Shift+G",
        },
      };
}
