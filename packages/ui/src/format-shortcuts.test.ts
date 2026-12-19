import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFormattingCommands } from "./editor-toolbar-model.js";
import {
  matchWritingShortcut,
  getWritingShortcutLabels,
  writingShortcutLabels,
  type WritingShortcutCommand,
} from "./format-shortcuts.js";

const keyEvent = (
  key: string,
  overrides: Partial<Parameters<typeof matchWritingShortcut>[0]> = {},
) => ({
  key,
  code: "",
  ctrlKey: true,
  metaKey: false,
  shiftKey: true,
  altKey: false,
  ...overrides,
});

describe("writing format shortcuts", () => {
  beforeEach(() => {
    vi.stubGlobal("navigator", { platform: "Win32" });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  for (const modifier of ["Control", "Meta"])
    it.each([
      ["`", "inlineCode"],
      ["~", "inlineCode"],
      ["k", "codeBlock"],
      ["K", "codeBlock"],
    ])(`matches ${modifier} Shift %s as %s`, (key, command) => {
      expect(
        matchWritingShortcut(
          keyEvent(key, {
            ctrlKey: modifier === "Control",
            metaKey: modifier === "Meta",
          }),
          "Win32",
        ),
      ).toBe(command);
    });

  it("recognizes the physical Backquote key under a different shifted glyph", () => {
    expect(
      matchWritingShortcut(keyEvent("Dead", { code: "Backquote" }), "Win32"),
    ).toBe("inlineCode");
  });

  it.each([
    ["Win32", "q", { code: "KeyQ" }, "blockquote"],
    ["Linux x86_64", "Q", { code: "KeyQ" }, "blockquote"],
    [
      "MacIntel",
      "q",
      { ctrlKey: false, metaKey: true, shiftKey: false, altKey: true },
      "blockquote",
    ],
    [
      "MacIntel",
      "œ",
      {
        code: "KeyQ",
        ctrlKey: false,
        metaKey: true,
        shiftKey: false,
        altKey: true,
      },
      "blockquote",
    ],
    ["MacIntel", "Q", { ctrlKey: false, metaKey: true }, null],
    ["MacIntel", "q", {}, null],
    [
      "Win32",
      "q",
      { ctrlKey: false, metaKey: true, shiftKey: false, altKey: true },
      null,
    ],
    ["MacIntel", "Q", { ctrlKey: false, metaKey: true, altKey: true }, null],
    ["Win32", "q", { altKey: true }, null],
    [
      "MacIntel",
      "œ",
      {
        code: "KeyQ",
        ctrlKey: true,
        metaKey: true,
        shiftKey: false,
        altKey: true,
      },
      null,
    ],
  ] as const)(
    "uses the safe quote chord on %s for %s",
    (platform, key, overrides, expected) => {
      expect(matchWritingShortcut(keyEvent(key, overrides), platform)).toBe(
        expected,
      );
    },
  );

  it.each([
    ["Win32", "Ctrl Shift Q"],
    ["Linux x86_64", "Ctrl Shift Q"],
    ["MacIntel", "⌘ Alt Q"],
    ["iPad", "⌘ Alt Q"],
  ])("shows the actual quote chord on %s", (platform, label) => {
    expect(getWritingShortcutLabels(platform).blockquote).toBe(label);
  });

  it.each(["k", "q", "`"])(
    "leaves other %s modifier combinations alone",
    (key) => {
      for (const overrides of [
        { ctrlKey: false },
        { shiftKey: false },
        { altKey: true },
        { ctrlKey: true, metaKey: true },
        { ctrlKey: false, metaKey: true, altKey: true },
      ])
        expect(
          matchWritingShortcut(keyEvent(key, overrides), "Win32"),
        ).toBeNull();
    },
  );

  it.each(["b", "i", "m", "o", "s", "c", "p", "Escape", "["])(
    "matches list and image chords while leaving other existing %s chords alone",
    (key) =>
      expect(
        matchWritingShortcut(keyEvent(key), "Win32", ["Mod-Shift-m"]),
      ).toBe(key === "[" ? "orderedList" : key === "i" ? "image" : null),
  );

  it.each([
    ["Win32", {}, "hardBreak"],
    ["Linux x86_64", {}, "hardBreak"],
    ["MacIntel", { ctrlKey: false, metaKey: true }, "hardBreak"],
    ["MacIntel", {}, null],
    ["Win32", { ctrlKey: false, metaKey: true }, null],
    ["Win32", { ctrlKey: false }, null],
    ["Win32", { shiftKey: false }, null],
    ["Win32", { altKey: true }, null],
    ["Win32", { metaKey: true }, null],
  ] as const)(
    "matches the explicit hard break on %s with %j",
    (platform, flags, expected) => {
      expect(matchWritingShortcut(keyEvent("Enter", flags), platform)).toBe(
        expected,
      );
    },
  );

  it.each(["inlineCode", "codeBlock", "blockquote", "hardBreak"] as const)(
    "shows the actual %s shortcut on the existing command",
    (command: WritingShortcutCommand) => {
      const run = vi.fn();
      const action = createFormattingCommands(run, true).find(
        (item) => item.id === "format-" + command,
      );
      expect(action?.shortcut).toBe(writingShortcutLabels[command]);
      expect(action?.disabled).toBe(true);
      action?.run();
      expect(run).toHaveBeenCalledExactlyOnceWith(command);
    },
  );
});
