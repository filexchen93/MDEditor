import { expect, it, vi } from "vitest";
import {
  createWritingFontCommands,
  createWritingViewCommands,
  createWritingWidthCommands,
  matchWritingFontShortcut,
  matchWritingViewShortcut,
  nextWritingFontSize,
  resolveWritingWidth,
} from "./writing-view-commands.js";
import { filterCommands } from "./command-model.js";

it("offers each writing width and executes the matching preset through search", () => {
  const choose = vi.fn();
  const commands = createWritingWidthCommands(choose);
  expect(filterCommands(commands, "写作区宽度")).toHaveLength(4);
  filterCommands(commands, "editor width wide")[0]!.run();
  filterCommands(commands, "恢复默认")[0]!.run();
  expect(choose.mock.calls).toEqual([["wide"], ["standard"]]);
  expect(resolveWritingWidth("standard").width).toBe(820);
  expect(resolveWritingWidth("fill").width).toBe("fill");
});
const event = (
  key: string,
  overrides: Partial<Parameters<typeof matchWritingViewShortcut>[0]> = {},
) => ({
  key,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...overrides,
});
it("matches platform font controls without consuming heading or unrelated keys", () => {
  const win = { ctrlKey: true, shiftKey: true };
  const mac = { metaKey: true, shiftKey: true };
  expect(
    matchWritingFontShortcut({ ...event("+", win), code: "Equal" }, "Win32"),
  ).toBe("increase");
  expect(
    matchWritingFontShortcut({ ...event("_", win), code: "Minus" }, "Win32"),
  ).toBe("decrease");
  expect(
    matchWritingFontShortcut(
      { ...event(")", mac), code: "Digit0" },
      "MacIntel",
    ),
  ).toBe("reset");
  expect(
    matchWritingFontShortcut(
      { ...event("=", { ctrlKey: true }), code: "Equal" },
      "Win32",
    ),
  ).toBeNull();
  expect(
    matchWritingFontShortcut({ ...event("=", win), code: "Equal" }, "MacIntel"),
  ).toBeNull();
  expect(
    matchWritingFontShortcut(
      { ...event("=", { ...win, altKey: true }), code: "Equal" },
      "Win32",
    ),
  ).toBeNull();
});

it("shares font limits, default, and available commands", () => {
  const adjust = vi.fn();
  expect(nextWritingFontSize(12, "decrease")).toBe(12);
  expect(nextWritingFontSize(24, "increase")).toBe(24);
  expect(nextWritingFontSize(23, "increase")).toBe(24);
  expect(nextWritingFontSize(12, "reset")).toBe(16);
  expect(createWritingFontCommands(16, adjust)[1]?.disabled).toBe(true);
  const commands = createWritingFontCommands(24, adjust);
  expect(commands[2]?.disabled).toBe(true);
  filterCommands(commands, "缩小字号")[0]!.run();
  expect(adjust).toHaveBeenCalledWith("decrease");
});
it.each([
  ["F8", "focusMode"],
  ["F9", "typewriterMode"],
] as const)("matches bare %s to %s", (key, mode) =>
  expect(matchWritingViewShortcut(event(key))).toBe(mode),
);
for (const key of ["F8", "F9"])
  it.each(["ctrlKey", "metaKey", "altKey", "shiftKey"] as const)(
    `${key} leaves %s combinations untouched`,
    (modifier) =>
      expect(
        matchWritingViewShortcut(event(key, { [modifier]: true })),
      ).toBeNull(),
  );
it.each(["F7", "F10", "MediaPlayPause", "f8"])(
  "leaves logical %s keys alone",
  (key) => expect(matchWritingViewShortcut(event(key))).toBeNull(),
);
it("shows the current enable/disable action without editing settings", () => {
  const modes = {
    focusMode: true,
    typewriterMode: false,
    codeLineNumbers: true,
  };
  const commands = createWritingViewCommands(() => {}, modes);
  expect(
    commands.map((c) => ({ id: c.id, label: c.label, key: c.shortcut })),
  ).toEqual([
    { id: "view-focusMode", label: "视图：关闭专注模式", key: "F8" },
    { id: "view-typewriterMode", label: "视图：开启打字机模式", key: "F9" },
    {
      id: "view-codeLineNumbers",
      label: "视图：关闭代码块行号",
      key: undefined,
    },
  ]);
  expect(modes).toEqual({
    focusMode: true,
    typewriterMode: false,
    codeLineNumbers: true,
  });
  expect(commands.every((c) => !c.disabled)).toBe(true);
});
it("routes each command to its existing view toggle", () => {
  const toggle = vi.fn();
  const commands = createWritingViewCommands(toggle, {
    focusMode: false,
    typewriterMode: false,
    codeLineNumbers: false,
  });
  commands[0]!.run();
  commands[1]!.run();
  commands[2]!.run();
  expect(toggle.mock.calls).toEqual([
    ["focusMode"],
    ["typewriterMode"],
    ["codeLineNumbers"],
  ]);
});
it.each([
  ["F8", ["view-focusMode"]],
  ["f8", ["view-focusMode"]],
  ["F9", ["view-typewriterMode"]],
  ["Ctrl F8", []],
  ["Shift F8", []],
  ["Alt F9", []],
  ["Meta F9", []],
  ["Command F8", []],
] as const)(
  "complete function-key search %s ignores descriptive text",
  (query, expected) => {
    const commands = [
      {
        id: "help",
        label: "F8 与 F9 的说明",
        keywords: "F8 F9",
        run: () => {},
      },
      ...createWritingViewCommands(() => {}, {
        focusMode: false,
        typewriterMode: false,
        codeLineNumbers: false,
      }),
    ];
    expect(filterCommands(commands, query).map((c) => c.id)).toEqual(expected);
  },
);
