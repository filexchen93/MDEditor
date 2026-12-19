import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { filterCommands, type AppCommand } from "./command-model.js";

const commands: readonly AppCommand[] = [
  {
    id: "bold",
    label: "格式：粗体",
    keywords: "bold format",
    shortcut: "Ctrl/⌘ B",
    run() {},
  },
  {
    id: "codeBlock",
    label: "格式：代码块",
    keywords: "codeBlock format",
    shortcut: "Ctrl/⌘ Shift K",
    run() {},
  },
  { id: "link", label: "格式：链接", shortcut: "Ctrl/⌘+K", run() {} },
  {
    id: "inlineCode",
    label: "格式：行内代码",
    keywords: "inlineCode format",
    shortcut: "Ctrl/⌘ Shift `",
    run() {},
  },
  { id: "quote", label: "格式：引用", shortcut: "Ctrl/⌘ Shift Q", run() {} },
  { id: "note", label: "脚注：跳转", shortcut: "Ctrl/⌘ Alt Enter", run() {} },
  {
    id: "save",
    label: "文件：保存",
    shortcut: "Ctrl/⌘+S",
    disabled: true,
    run() {},
  },
  { id: "keyword", label: "shortcut B", keywords: "ctrl bold", run() {} },
];
const ids = (query: string) =>
  filterCommands(commands, query).map((item) => item.id);

describe("shortcut queries in command search", () => {
  beforeEach(() => {
    vi.stubGlobal("navigator", { platform: "Win32" });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  it.each([
    "Ctrl B",
    "CTRL+B",
    " ctrl + b ",
    "Control B",
    "Cmd B",
    "Command+B",
    "Meta B",
    "⌘ B",
    "Ctrl/⌘ B",
  ])("matches %s to the exact chord instead of codeBlock's letter B", (query) =>
    expect(ids(query)).toEqual(["bold"]),
  );
  it.each(["Ctrl K", "ctrl+k", "⌘+K"])(
    "does not confuse %s with the shifted code-block chord",
    (query) => expect(ids(query)).toEqual(["link"]),
  );
  it.each(["Ctrl Shift K", "Ctrl+Shift+K", "⌘ Shift K", "Shift Control K"])(
    "finds the shifted %s chord regardless of spacing and modifier order",
    (query) => expect(ids(query)).toEqual(["codeBlock"]),
  );
  it.each(["Ctrl Shift `", "Cmd+Shift+`"])(
    "finds %s including a punctuation key",
    (query) => expect(ids(query)).toEqual(["inlineCode"]),
  );
  it.each(["Ctrl Alt Enter", "Command+Alt+Enter"])(
    "finds %s with the full modifier set",
    (query) => expect(ids(query)).toEqual(["note"]),
  );
  it.each(["Ctrl Shift B", "Alt K", "Ctrl Enter"])(
    "keeps a missing chord %s empty",
    (query) => expect(ids(query)).toEqual([]),
  );
  it("preserves ordinary multilingual and partial searches, order and disabled commands", () => {
    expect(ids("文字 missing")).toEqual([]);
    expect(ids("code format")).toEqual(["codeBlock", "inlineCode"]);
    expect(ids("代码 Ctrl")).toEqual(["codeBlock", "inlineCode"]);
    expect(ids("Ctrl Shift")).toEqual(["codeBlock", "inlineCode", "quote"]);
    expect(ids("")).toEqual(commands.map((command) => command.id));
    expect(filterCommands(commands, "Ctrl+S")[0]?.disabled).toBe(true);
  });
});
