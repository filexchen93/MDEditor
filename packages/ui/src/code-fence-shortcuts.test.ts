import { afterEach, expect, it, vi } from "vitest";
import {
  getWritingShortcutLabels,
  matchWritingShortcut,
} from "./format-shortcuts.js";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});
const chord = {
  key: "c",
  code: "KeyC",
  ctrlKey: false,
  metaKey: true,
  altKey: true,
  shiftKey: false,
};
it.each(["MacIntel", "iPad"])(
  "supports the documented code-fence chord on %s",
  (platform) => {
    for (const key of ["c", "C", "ç", "Dead"])
      expect(matchWritingShortcut({ ...chord, key }, platform)).toBe(
        "codeBlock",
      );
    expect(getWritingShortcutLabels(platform).codeBlock).toBe("⌘ Alt C");
    expect(matchWritingShortcut(chord, platform, ["Mod-Alt-c"])).toBeNull();
  },
);
it.each([
  { ctrlKey: true },
  { metaKey: false },
  { shiftKey: true },
  { altKey: false },
  { key: "ç", code: "KeyV" },
  { key: "v", code: "KeyC" },
])("does not consume an unrelated modifier/key combination %j", (changed) => {
  expect(matchWritingShortcut({ ...chord, ...changed }, "MacIntel")).toBeNull();
});
it.each(["Win32", "Linux x86_64"])(
  "keeps Option-C outside the code-fence route on %s",
  (platform) => {
    expect(matchWritingShortcut(chord, platform)).toBeNull();
    expect(
      matchWritingShortcut(
        { ...chord, metaKey: false, ctrlKey: true },
        platform,
      ),
    ).toBeNull();
    expect(getWritingShortcutLabels(platform).codeBlock).toBe("Ctrl/⌘ Shift K");
  },
);
it.each(["Win32", "Linux x86_64", "MacIntel"])(
  "preserves the legacy code-fence chord on %s",
  (platform) => {
    const legacy = {
      ...chord,
      key: "K",
      code: "KeyK",
      altKey: false,
      shiftKey: true,
      ctrlKey: platform !== "MacIntel",
      metaKey: platform === "MacIntel",
    };
    expect(matchWritingShortcut(legacy, platform)).toBe("codeBlock");
    expect(matchWritingShortcut(legacy, platform, ["Mod-Shift-k"])).toBeNull();
    expect(matchWritingShortcut(legacy, platform, ["Mod-Alt-c"])).toBe(
      "codeBlock",
    );
  },
);
it.each(["Win32", "MacIntel"])(
  "keeps hints, command search and reservations consistent on %s",
  async (platform) => {
    vi.stubGlobal("navigator", { platform });
    vi.resetModules();
    const { createFormattingCommands } =
      await import("./editor-toolbar-model.js");
    const { filterCommands } = await import("./command-model.js");
    const run = vi.fn();
    const commands = (reserved: string[] = []) =>
      createFormattingCommands(run, false, false, reserved);
    const code = (reserved: string[] = []) =>
      commands(reserved).find((item) => item.id === "format-codeBlock")!;
    expect(code().shortcut).toBe(
      platform === "MacIntel" ? "⌘ Alt C" : "Ctrl/⌘ Shift K",
    );
    expect(
      filterCommands(
        commands(),
        platform === "MacIntel" ? "Cmd Option C" : "Ctrl Shift K",
      ).map((item) => item.id),
    ).toEqual(["format-codeBlock"]);
    expect(
      filterCommands(commands(), "Cmd Shift K").map((item) => item.id),
    ).toEqual(["format-codeBlock"]);
    if (platform === "MacIntel") {
      expect(code(["Mod-Alt-c"]).shortcut).toBe("⌘ Shift K");
      expect(filterCommands(commands(["Mod-Alt-c"]), "Cmd Alt C")).toEqual([]);
      expect(
        filterCommands(commands(["Mod-Alt-c"]), "Cmd Shift K").map(
          (item) => item.id,
        ),
      ).toEqual(["format-codeBlock"]);
      expect(code(["Mod-Shift-k"]).shortcut).toBe("⌘ Alt C");
      expect(filterCommands(commands(["Mod-Shift-k"]), "Cmd Shift K")).toEqual(
        [],
      );
    }
    expect(code(["Mod-Alt-c", "Mod-Shift-k"]).shortcut).toBeUndefined();
    code(["Mod-Alt-c", "Mod-Shift-k"]).run();
    expect(run).toHaveBeenCalledExactlyOnceWith("codeBlock");
  },
);

it("finds shortcut aliases once while retaining disabled state and exact modifiers", async () => {
  const { filterCommands } = await import("./command-model.js");
  const command = {
    id: "example",
    label: "代码块",
    shortcut: "Ctrl Alt C",
    shortcutAliases: ["Ctrl Shift K", "CTRL+SHIFT+K"],
    disabled: true,
    run: vi.fn(),
  };
  expect(filterCommands([command], "ctrl+shift+k")).toEqual([command]);
  expect(filterCommands([command], "shift k")).toEqual([command]);
  expect(filterCommands([command], "ctrl k")).toEqual([]);
  expect(command.run).not.toHaveBeenCalled();
});
