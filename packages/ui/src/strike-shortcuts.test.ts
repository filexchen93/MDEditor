import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getWritingShortcutLabels,
  matchWritingShortcut,
} from "./format-shortcuts.js";
import { createFormattingCommands } from "./editor-toolbar-model.js";

const event = (
  overrides: Partial<Parameters<typeof matchWritingShortcut>[0]> = {},
) => ({
  key: "%",
  code: "Digit5",
  ctrlKey: false,
  metaKey: false,
  shiftKey: true,
  altKey: true,
  ...overrides,
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("platform strike shortcuts", () => {
  it.each(["Win32", "Linux x86_64"])("uses Alt Shift 5 on %s", (platform) => {
    for (const key of ["5", "%", "Dead"])
      expect(matchWritingShortcut(event({ key }), platform)).toBe(
        "strikethrough",
      );
    expect(getWritingShortcutLabels(platform)).toMatchObject({
      strikethrough: "Alt Shift 5",
    });
  });
  it.each([
    { shiftKey: false },
    { altKey: false },
    { ctrlKey: true },
    { metaKey: true },
    { key: "4", code: "Digit4" },
  ])("keeps other Windows combinations unchanged: %o", (overrides) => {
    expect(matchWritingShortcut(event(overrides), "Win32")).toBeNull();
  });
  it.each(["`", "~", "Dead"])(
    "uses physical Control Shift Backquote on Mac for %s",
    (key) => {
      expect(
        matchWritingShortcut(
          event({ key, code: "Backquote", ctrlKey: true, altKey: false }),
          "MacIntel",
        ),
      ).toBe("strikethrough");
      expect(getWritingShortcutLabels("MacIntel")).toMatchObject({
        strikethrough: "Ctrl Shift `",
      });
    },
  );
  it("keeps Command Shift Backquote as Mac inline code", () => {
    expect(
      matchWritingShortcut(
        event({ key: "~", code: "Backquote", metaKey: true, altKey: false }),
        "MacIntel",
      ),
    ).toBe("inlineCode");
    expect(matchWritingShortcut(event(), "MacIntel")).toBeNull();
    expect(
      matchWritingShortcut(
        event({
          key: "`",
          code: "Backquote",
          ctrlKey: true,
          metaKey: true,
          altKey: false,
        }),
        "MacIntel",
      ),
    ).toBeNull();
  });
  it("routes strike through the existing disabled-aware formatting command", () => {
    const run = vi.fn();
    const command = createFormattingCommands(run, true).find(
      (item) => item.id === "format-strikethrough",
    );
    expect(command?.shortcut).toBe(getWritingShortcutLabels().strikethrough);
    expect(command?.disabled).toBe(true);
    command?.run();
    expect(run).toHaveBeenCalledExactlyOnceWith("strikethrough");
  });
  it.each([
    ["Ctrl Shift `", ["strike"]],
    ["Control+Shift+`", ["strike"]],
    ["Cmd Shift `", ["code"]],
    ["⌘+Shift+`", ["code"]],
    ["Command Shift `", ["code"]],
    ["Meta Shift `", ["code"]],
    ["Ctrl+Cmd+Shift+`", []],
  ])("Mac command search distinguishes %s", async (query, expected) => {
    vi.stubGlobal("navigator", { platform: "MacIntel" });
    vi.resetModules();
    const { filterCommands } = await import("./command-model.js");
    const commands = [
      {
        id: "code",
        label: "行内代码",
        shortcut: "Ctrl/⌘ Shift `",
        run: () => {},
      },
      {
        id: "strike",
        label: "删除线",
        shortcut: "Ctrl Shift `",
        run: () => {},
      },
    ];
    expect(filterCommands(commands, query).map((item) => item.id)).toEqual(
      expected,
    );
  });
});
