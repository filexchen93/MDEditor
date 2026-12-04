import { expect, it, vi } from "vitest";
import { matchWritingShortcut } from "./format-shortcuts.js";
import {
  createFormattingCommands,
  isHeadingAdjustmentAvailable,
} from "./editor-toolbar-model.js";
import { filterCommands } from "./command-model.js";
for (const platform of ["Win32", "Linux x86_64", "MacIntel"])
  for (const [key, command] of [
    ["=", "promoteHeading"],
    ["-", "demoteHeading"],
  ] as const) {
    const event = {
      key,
      code: key === "=" ? "Equal" : "Minus",
      ctrlKey: platform !== "MacIntel",
      metaKey: platform === "MacIntel",
      shiftKey: false,
      altKey: false,
    };
    it(`${platform} routes ${key} as ${command}`, () => {
      expect(matchWritingShortcut(event, platform)).toBe(command);
      expect(matchWritingShortcut(event, platform, ["Mod-" + key])).toBeNull();
      for (const changed of [
        { shiftKey: true },
        { altKey: true },
        { ctrlKey: true, metaKey: true },
        { ctrlKey: false, metaKey: false },
      ])
        expect(
          matchWritingShortcut({ ...event, ...changed }, platform),
        ).toBeNull();
      const run = vi.fn();
      const action = createFormattingCommands(run, false).find(
        (a) => a.id === "format-" + command,
      )!;
      expect(action.shortcut).toBe("Ctrl/⌘ " + key);
      action.run();
      expect(run).toHaveBeenCalledExactlyOnceWith(command);
      expect(
        createFormattingCommands(run, false, false, ["Mod-" + key]).find(
          (a) => a.id === action.id,
        )?.shortcut,
      ).toBeUndefined();
    });
  }
it.each([
  ["提升标题级别", "promoteHeading"],
  ["标题升一级", "promoteHeading"],
  ["promote heading", "promoteHeading"],
  ["降低标题级别", "demoteHeading"],
  ["标题降一级", "demoteHeading"],
  ["demote heading", "demoteHeading"],
])("discovers %s", (query, command) => {
  expect(
    filterCommands(createFormattingCommands(vi.fn(), false), query).map(
      (a) => a.id,
    ),
  ).toEqual(["format-" + command]);
});

it("uses precise heading availability and keeps unknown large contexts available", () => {
  expect(
    isHeadingAdjustmentAvailable("promoteHeading", {
      headingAdjustment: { promote: false, demote: true },
    }),
  ).toBe(false);
  expect(
    isHeadingAdjustmentAvailable("demoteHeading", {
      headingAdjustment: { promote: false, demote: true },
    }),
  ).toBe(true);
  expect(isHeadingAdjustmentAvailable("promoteHeading", {})).toBe(true);
  expect(isHeadingAdjustmentAvailable("promoteHeading", null)).toBe(false);
  expect(isHeadingAdjustmentAvailable("bold", null)).toBe(true);
});
