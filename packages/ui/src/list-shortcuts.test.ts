import { afterEach, expect, it, vi } from "vitest";
import {
  getWritingShortcutLabels,
  matchWritingShortcut,
} from "./format-shortcuts.js";
import { DEFAULT_SHORTCUTS, matchShortcut } from "./settings.js";

const event = (
  key: string,
  overrides: Partial<Parameters<typeof matchWritingShortcut>[0]> = {},
) => ({
  key,
  code: "",
  ctrlKey: true,
  metaKey: false,
  altKey: false,
  shiftKey: true,
  ...overrides,
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

it.each([
  ["[", "", "orderedList"],
  ["{", "BracketLeft", "orderedList"],
  ["Dead", "BracketLeft", "orderedList"],
  ["]", "", "bulletList"],
  ["}", "BracketRight", "bulletList"],
  ["Dead", "BracketRight", "bulletList"],
] as const)("Windows list key %s/%s resolves %s", (key, code, command) => {
  expect(matchWritingShortcut(event(key, { code }), "Win32")).toBe(command);
  expect(matchWritingShortcut(event(key, { code }), "Linux x86_64")).toBe(
    command,
  );
});
it.each([
  ["o", "KeyO", "orderedList"],
  ["ø", "KeyO", "orderedList"],
  ["u", "KeyU", "bulletList"],
  ["Dead", "KeyU", "bulletList"],
] as const)("Mac Option glyph %s/%s resolves %s", (key, code, command) => {
  expect(
    matchWritingShortcut(
      event(key, {
        code,
        ctrlKey: false,
        metaKey: true,
        altKey: true,
        shiftKey: false,
      }),
      "MacIntel",
    ),
  ).toBe(command);
});
it.each([
  { shiftKey: false },
  { altKey: true },
  { ctrlKey: false, metaKey: true },
  { ctrlKey: true, metaKey: true },
])("Windows brackets retain other modifier combinations: %o", (overrides) => {
  expect(matchWritingShortcut(event("[", overrides), "Win32")).toBeNull();
});
it("keeps an assigned Mac application chord ahead of the list command", () => {
  const key = event("ø", {
    code: "KeyO",
    ctrlKey: false,
    metaKey: true,
    altKey: true,
    shiftKey: false,
  });
  expect(matchWritingShortcut(key, "MacIntel", ["Mod-Alt-o"])).toBeNull();
  expect(
    matchShortcut(
      key,
      { ...DEFAULT_SHORTCUTS, toggleOutline: "Mod-Alt-o" },
      "MacIntel",
    ),
  ).toBe("toggleOutline");
  expect(matchWritingShortcut(key, "MacIntel", ["Mod-Alt-m"])).toBe(
    "orderedList",
  );
});
it.each([
  ["MacIntel", "Ctrl Shift [", "Ctrl Shift ]", false],
  ["Win32", "Ctrl Shift [", "Ctrl Shift ]", true],
] as const)(
  "shows platform metadata on %s",
  (platform, orderedList, bulletList, windows) => {
    expect(getWritingShortcutLabels(platform)).toMatchObject(
      windows
        ? { orderedList, bulletList }
        : { orderedList: "⌘ Alt O", bulletList: "⌘ Alt U" },
    );
  },
);
it.each(["o", "s", "m", "n", "p", "c"])(
  "Mac custom Option %s accepts its non-Latin physical key",
  (key) => {
    expect(
      matchShortcut(
        event("Dead", {
          code: "Key" + key.toUpperCase(),
          ctrlKey: false,
          metaKey: true,
          altKey: true,
          shiftKey: false,
        }),
        { ...DEFAULT_SHORTCUTS, toggleOutline: "Mod-Alt-" + key },
        "MacIntel",
      ),
    ).not.toBeNull();
  },
);
it("does not reinterpret Windows AltGr glyphs or ordinary logical letters", () => {
  const shortcuts = { ...DEFAULT_SHORTCUTS, toggleOutline: "Mod-Alt-o" };
  expect(
    matchShortcut(
      event("ø", {
        code: "KeyO",
        ctrlKey: true,
        altKey: true,
        shiftKey: false,
      }),
      shortcuts,
      "Win32",
    ),
  ).toBeNull();
  expect(
    matchShortcut(
      event("x", {
        code: "KeyO",
        ctrlKey: false,
        metaKey: true,
        altKey: true,
        shiftKey: false,
      }),
      shortcuts,
      "MacIntel",
    ),
  ).toBeNull();
});
it("updates Mac palette metadata as an application binding reserves and releases the chord", async () => {
  vi.stubGlobal("navigator", { platform: "MacIntel" });
  vi.resetModules();
  const { createFormattingCommands } =
    await import("./editor-toolbar-model.js");
  const { filterCommands } = await import("./command-model.js");
  const commands = (reserved: readonly string[]) =>
    createFormattingCommands(() => {}, false, false, reserved);
  expect(filterCommands(commands([]), "Cmd Alt O").map((c) => c.id)).toEqual([
    "format-orderedList",
  ]);
  expect(filterCommands(commands(["Mod-Alt-o"]), "Cmd Alt O")).toEqual([]);
  expect(filterCommands(commands([]), "Cmd Alt O").map((c) => c.id)).toEqual([
    "format-orderedList",
  ]);
  expect(
    filterCommands(commands(["Mod-Alt-o"]), "Cmd Alt U").map((c) => c.id),
  ).toEqual(["format-bulletList"]);
});
