import { afterEach, expect, it, vi } from "vitest";
import {
  getWritingShortcutLabels,
  matchWritingShortcut,
} from "./format-shortcuts.js";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

const imageKey = (
  platform: string,
  overrides: Partial<KeyboardEvent> = {},
) => ({
  key: "i",
  code: "KeyI",
  ctrlKey: true,
  metaKey: platform === "MacIntel",
  shiftKey: platform !== "MacIntel",
  altKey: false,
  ...overrides,
});

it.each(["Win32", "Linux x86_64", "MacIntel"])(
  "recognizes the image chord on %s without claiming italic",
  (platform) => {
    expect(matchWritingShortcut(imageKey(platform), platform)).toBe("image");
    expect(
      matchWritingShortcut(imageKey(platform, { key: "I" }), platform),
    ).toBe("image");
    expect(
      matchWritingShortcut(
        imageKey(platform, {
          shiftKey: false,
          ctrlKey: platform !== "MacIntel",
        }),
        platform,
      ),
    ).toBeNull();
  },
);

it.each([
  ["Win32", { ctrlKey: false }],
  ["Win32", { metaKey: true }],
  ["Win32", { altKey: true }],
  ["Win32", { key: "Dead" }],
  ["MacIntel", { ctrlKey: false }],
  ["MacIntel", { metaKey: false }],
  ["MacIntel", { shiftKey: true }],
  ["MacIntel", { altKey: true }],
  ["MacIntel", { key: "Dead" }],
] as const)(
  "leaves unrelated %s image modifiers alone: %j",
  (platform, overrides) => {
    expect(
      matchWritingShortcut(imageKey(platform, overrides), platform),
    ).toBeNull();
  },
);

it.each([
  ["Win32", "Ctrl Shift I"],
  ["MacIntel", "⌘ Ctrl I"],
] as const)(
  "advertises and finds the exact image chord on %s",
  async (platform, label) => {
    vi.stubGlobal("navigator", { platform });
    vi.resetModules();
    const { createFormattingCommands } =
      await import("./editor-toolbar-model.js");
    const { filterCommands } = await import("./command-model.js");
    const run = vi.fn();
    const commands = createFormattingCommands(run, false);
    expect(getWritingShortcutLabels(platform)).toMatchObject({ image: label });
    const matches = filterCommands(commands, label);
    expect(matches.map((c) => c.id)).toEqual(["format-image"]);
    matches[0]!.run();
    expect(run).toHaveBeenCalledExactlyOnceWith("image");
    expect(
      filterCommands(
        commands,
        platform === "MacIntel" ? "⌘ Shift I" : "Ctrl I",
      ).map((command) => command.id),
    ).toEqual(platform === "MacIntel" ? [] : ["format-italic"]);
  },
);
