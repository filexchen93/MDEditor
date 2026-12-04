import { describe, expect, it } from "vitest";
import { createUntitledSession } from "@mdeditor/document-session";
import {
  matchDocumentNavigationShortcut,
  getDocumentNavigationShortcutLabels,
} from "./document-navigation.js";
import { workspaceReducer, type WorkspaceState } from "./workspace.js";
import {
  DEFAULT_SHORTCUTS,
  hasShortcutConflict,
  matchShortcut,
  parseAppSettings,
} from "./settings.js";
import { matchWritingShortcut } from "./format-shortcuts.js";

const key = (overrides: Partial<KeyboardEvent> = {}) => ({
  key: "Tab",
  code: "Tab",
  ctrlKey: true,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...overrides,
});
describe("document navigation keys", () => {
  for (const platform of ["Win32", "Linux x86_64", "MacIntel", "iPad"])
    it.each([false, true])(
      `uses Ctrl Tab on ${platform}, reverse=%s`,
      (shiftKey) => {
        expect(
          matchDocumentNavigationShortcut(key({ shiftKey }), platform),
        ).toBe(shiftKey ? -1 : 1);
      },
    );
  it.each(["`", "§", "Dead"])(
    "recognizes Mac physical Backquote with key %s",
    (value) => {
      expect(
        matchDocumentNavigationShortcut(
          key({ key: value, code: "Backquote", ctrlKey: false, metaKey: true }),
          "MacIntel",
        ),
      ).toBe(1);
    },
  );
  it.each([
    ["MacIntel", key({ ctrlKey: false, metaKey: true })],
    [
      "Win32",
      key({ key: "`", code: "Backquote", ctrlKey: false, metaKey: true }),
    ],
    [
      "MacIntel",
      key({
        key: "~",
        code: "Backquote",
        ctrlKey: false,
        metaKey: true,
        shiftKey: true,
      }),
    ],
    ["MacIntel", key({ key: "~", code: "Backquote", shiftKey: true })],
    ["Win32", key({ metaKey: true })],
    ["Win32", key({ altKey: true })],
    ["Win32", key({ ctrlKey: false })],
    [
      "MacIntel",
      key({
        key: "`",
        code: "Backquote",
        ctrlKey: false,
        metaKey: true,
        altKey: true,
      }),
    ],
  ] as const)(
    "leaves unrelated system or formatting chord intact on %s: %j",
    (platform, event) => {
      expect(matchDocumentNavigationShortcut(event, platform)).toBeNull();
    },
  );
  it("keeps Mac inline code and strikethrough distinct from cycling", () => {
    expect(
      matchWritingShortcut(
        key({
          key: "~",
          code: "Backquote",
          ctrlKey: false,
          metaKey: true,
          shiftKey: true,
        }),
        "MacIntel",
      ),
    ).toBe("inlineCode");
    expect(
      matchWritingShortcut(
        key({ key: "~", code: "Backquote", shiftKey: true }),
        "MacIntel",
      ),
    ).toBe("strikethrough");
  });
  it("advertises the Mac alias and conflict-free reverse chord", () => {
    expect(getDocumentNavigationShortcutLabels("MacIntel")).toEqual({
      next: "⌘ `",
      nextAliases: ["Ctrl Tab"],
      previous: "Ctrl Shift Tab",
    });
    expect(getDocumentNavigationShortcutLabels("Win32")).toEqual({
      next: "Ctrl Tab",
      nextAliases: [],
      previous: "Ctrl Shift Tab",
    });
  });
});

const workspace = (activeId = "c"): WorkspaceState => ({
  activeId,
  tabs: ["a", "b", "c"].map((id) => ({
    id,
    session: { ...createUntitledSession(id), currentRevision: 1 },
  })),
});
describe("queued document cycling", () => {
  it.each([
    ["c", 1, "a"],
    ["a", -1, "c"],
    ["b", 1, "c"],
    ["b", -1, "a"],
  ] as const)("moves %s by %s to %s", (activeId, direction, expected) => {
    const before = workspace(activeId);
    const after = workspaceReducer(before, { type: "cycle", direction });
    expect(after.activeId).toBe(expected);
    expect(after.tabs).toBe(before.tabs);
    expect(before.activeId).toBe(activeId);
  });
  it("applies each queued move to the previous reducer result", () => {
    const original = workspace();
    let current = original;
    for (const direction of [1, 1, -1, -1, -1, 1] as const)
      current = workspaceReducer(current, { type: "cycle", direction });
    expect(current.activeId).toBe(original.activeId);
    expect(current.tabs).toBe(original.tabs);
    expect(
      current.tabs.every(({ session }) => session.currentRevision === 1),
    ).toBe(true);
  });
  it("leaves a single-tab workspace unchanged", () => {
    const before = { activeId: "a", tabs: workspace().tabs.slice(0, 1) };
    expect(workspaceReducer(before, { type: "cycle", direction: 1 })).toBe(
      before,
    );
    expect(workspaceReducer(before, { type: "cycle", direction: -1 })).toBe(
      before,
    );
  });
  it("does not pick an arbitrary tab from an invalid active id", () => {
    const before = workspace("missing");
    expect(workspaceReducer(before, { type: "cycle", direction: 1 })).toBe(
      before,
    );
  });
});

describe("close document preferences", () => {
  it("migrates existing preferences without changing their bindings", () => {
    const shortcuts = { ...DEFAULT_SHORTCUTS } as Record<string, string>;
    delete shortcuts.closeDocument;
    shortcuts.openDocument = "Mod-Alt-o";
    expect(parseAppSettings(JSON.stringify({ shortcuts })).shortcuts).toEqual({
      ...DEFAULT_SHORTCUTS,
      openDocument: "Mod-Alt-o",
    });
  });
  it.each(["Mod-w", "Mod-Alt-w"])("persists %s", (closeDocument) => {
    expect(
      parseAppSettings(JSON.stringify({ shortcuts: { closeDocument } }))
        .shortcuts.closeDocument,
    ).toBe(closeDocument);
  });
  it("rejects another command's binding", () => {
    expect(
      parseAppSettings(
        JSON.stringify({ shortcuts: { closeDocument: "Mod-s" } }),
      ).shortcuts.closeDocument,
    ).toBe("Mod-w");
    expect(
      hasShortcutConflict(DEFAULT_SHORTCUTS, "saveDocument", "Mod-w"),
    ).toBe(true);
  });
  it.each([
    { ctrlKey: true, metaKey: false },
    { ctrlKey: false, metaKey: true },
  ])("matches the platform modifier %j", (modifier) => {
    expect(
      matchShortcut(
        key({ key: "w", code: "KeyW", ...modifier }),
        DEFAULT_SHORTCUTS,
      ),
    ).toBe("closeDocument");
  });
});
