import { expect, it } from "vitest";
import { matchWritingShortcut } from "./format-shortcuts.js";
import { createFormattingCommands } from "./editor-toolbar-model.js";
const key = (ctrlKey: boolean, metaKey: boolean, overrides = {}) => ({
  key: "u",
  code: "KeyU",
  ctrlKey,
  metaKey,
  shiftKey: false,
  altKey: false,
  ...overrides,
});
it.each([
  ["Win32", true, false],
  ["Linux x86_64", true, false],
  ["MacIntel", false, true],
] as const)("matches underline on %s", (platform, ctrl, meta) =>
  expect(matchWritingShortcut(key(ctrl, meta), platform)).toBe("underline"),
);
it.each([
  { shiftKey: true },
  { altKey: true },
  { ctrlKey: true, metaKey: true },
  { ctrlKey: false, metaKey: false },
])("ignores modified underline %j", (overrides) =>
  expect(matchWritingShortcut(key(true, false, overrides), "Win32")).toBeNull(),
);
it("shows and executes the underline command", () => {
  const calls: string[] = [];
  const command = createFormattingCommands((c) => calls.push(c), false).find(
    (c) => c.id === "format-underline",
  );
  expect(command?.shortcut).toBe("Ctrl/⌘ U");
  command?.run();
  expect(calls).toEqual(["underline"]);
});
