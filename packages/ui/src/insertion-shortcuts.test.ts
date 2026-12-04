import { afterEach, expect, it, vi } from "vitest";
import {
  getWritingShortcutLabels,
  matchWritingShortcut,
} from "./format-shortcuts.js";
import {
  DEFAULT_SHORTCUTS,
  matchShortcut,
  parseAppSettings,
} from "./settings.js";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});
const event = (
  key: string,
  platform = "Win32",
  altKey = false,
  shiftKey = false,
) => ({
  key,
  code: "Key" + key.toUpperCase(),
  ctrlKey: platform !== "MacIntel",
  metaKey: platform === "MacIntel",
  altKey,
  shiftKey,
});
it.each([
  ["Win32", "t", false, false, "table"],
  ["Linux x86_64", "T", false, false, "table"],
  ["Win32", "m", false, true, "mathBlock"],
  ["Linux x86_64", "M", false, true, "mathBlock"],
  ["MacIntel", "t", true, false, "table"],
  ["MacIntel", "b", true, false, "mathBlock"],
  ["MacIntel", "t", false, false, null],
  ["MacIntel", "m", false, true, null],
  ["Win32", "t", true, false, null],
  ["Win32", "t", false, true, null],
  ["Win32", "m", false, false, null],
  ["MacIntel", "b", true, true, null],
] as const)(
  "insertion chord %s %s Alt=%s Shift=%s",
  (platform, key, alt, shift, command) => {
    expect(
      matchWritingShortcut(event(key, platform, alt, shift), platform),
    ).toBe(command);
  },
);
it.each([
  ["t", "KeyT", "table"],
  ["∫", "KeyB", "mathBlock"],
] as const)("Mac Option physical key %s", (key, code, command) => {
  expect(
    matchWritingShortcut({ ...event(key, "MacIntel", true), code }, "MacIntel"),
  ).toBe(command);
});
it.each([
  ["Win32", "m", false, true, "Mod-Shift-m"],
  ["Win32", "t", false, false, "Mod-t"],
  ["MacIntel", "t", true, false, "Mod-Alt-t"],
  ["MacIntel", "b", true, false, "Mod-Alt-b"],
] as const)(
  "application reservation wins on %s %s",
  (platform, key, alt, shift, chord) => {
    const keyEvent = event(key, platform, alt, shift);
    expect(matchWritingShortcut(keyEvent, platform, [chord])).toBeNull();
    expect(matchWritingShortcut(keyEvent, platform, [])).not.toBeNull();
  },
);
it("uses the source-mode chord by default and retains saved legacy mode bindings", () => {
  expect(DEFAULT_SHORTCUTS.toggleMode).toBe("Mod-/");
  expect(matchShortcut(event("/"), DEFAULT_SHORTCUTS)).toBe("toggleMode");
  expect(
    parseAppSettings(
      JSON.stringify({ shortcuts: { toggleMode: "Mod-Shift-m" } }),
    ).shortcuts.toggleMode,
  ).toBe("Mod-Shift-m");
  expect(
    parseAppSettings(JSON.stringify({ shortcuts: { toggleMode: "Mod-/" } }))
      .shortcuts.toggleMode,
  ).toBe("Mod-/");
});
it.each(["Win32", "MacIntel"])(
  "insertion metadata and reserved palette hints on %s",
  async (platform) => {
    vi.stubGlobal("navigator", { platform });
    vi.resetModules();
    const { createFormattingCommands } =
      await import("./editor-toolbar-model.js");
    const labels = getWritingShortcutLabels(platform);
    expect(labels).toMatchObject(
      platform === "MacIntel"
        ? { table: "⌘ Alt T", mathBlock: "⌘ Alt B" }
        : { table: "Ctrl T", mathBlock: "Ctrl Shift M" },
    );
    const commands = createFormattingCommands(
      () => {},
      false,
      false,
      platform === "MacIntel" ? ["Mod-Alt-b"] : ["Mod-Shift-m"],
    );
    expect(
      commands.find((c) => c.id === "format-mathBlock")?.shortcut,
    ).toBeUndefined();
    expect(commands.find((c) => c.id === "format-table")?.shortcut).toBe(
      platform === "MacIntel" ? "⌘ Alt T" : "Ctrl T",
    );
  },
);
