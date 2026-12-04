import { describe, expect, it } from "vitest";
import { rememberClosedFile } from "./closed-files.js";
import {
  DEFAULT_SHORTCUTS,
  hasShortcutConflict,
  matchShortcut,
  parseAppSettings,
} from "./settings.js";

describe("closed file history", () => {
  it("keeps latest closure first without mutating the previous history", () => {
    const before = Object.freeze(["second.md", "first.md"]);
    expect(rememberClosedFile(before, "third.md")).toEqual([
      "third.md",
      "second.md",
      "first.md",
    ]);
    expect(before).toEqual(["second.md", "first.md"]);
  });
  it("moves a repeatedly closed file to the front only once", () => {
    expect(rememberClosedFile(["b.md", "a.md", "c.md"], "a.md")).toEqual([
      "a.md",
      "b.md",
      "c.md",
    ]);
  });
  it("bounds session history to twenty paths", () => {
    let paths: readonly string[] = [];
    for (let i = 0; i < 100; i++) paths = rememberClosedFile(paths, `${i}.md`);
    expect(paths).toEqual(
      Array.from({ length: 20 }, (_, index) => `${99 - index}.md`),
    );
  });
  it("preserves unicode paths exactly", () => {
    expect(rememberClosedFile([], "D:\\草稿\\中文🙂.md")).toEqual([
      "D:\\草稿\\中文🙂.md",
    ]);
  });
});

describe("reopen shortcut settings", () => {
  it("adds the default to existing saved preferences", () => {
    const shortcuts = { ...DEFAULT_SHORTCUTS } as Record<string, string>;
    delete shortcuts.reopenClosedFile;
    shortcuts.openDocument = "Mod-Alt-o";
    expect(parseAppSettings(JSON.stringify({ shortcuts })).shortcuts).toEqual({
      ...DEFAULT_SHORTCUTS,
      openDocument: "Mod-Alt-o",
    });
  });
  it.each(["Mod-Shift-t", "Mod-Alt-t"])(
    "persists supported reopen binding %s",
    (reopenClosedFile) => {
      expect(
        parseAppSettings(JSON.stringify({ shortcuts: { reopenClosedFile } }))
          .shortcuts.reopenClosedFile,
      ).toBe(reopenClosedFile);
    },
  );
  it("rejects a binding already reserved by another action", () => {
    expect(
      parseAppSettings(
        JSON.stringify({ shortcuts: { reopenClosedFile: "Mod-s" } }),
      ).shortcuts.reopenClosedFile,
    ).toBe("Mod-Shift-t");
    expect(
      hasShortcutConflict(DEFAULT_SHORTCUTS, "openDocument", "Mod-Shift-t"),
    ).toBe(true);
  });
  it.each([
    { ctrlKey: true, metaKey: false },
    { ctrlKey: false, metaKey: true },
  ])("recognizes the platform modifier %j", (modifier) => {
    expect(
      matchShortcut(
        { key: "T", shiftKey: true, altKey: false, ...modifier },
        DEFAULT_SHORTCUTS,
      ),
    ).toBe("reopenClosedFile");
  });
});
