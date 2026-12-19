import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { filterCommands } from "./command-model.js";
import { createFormattingCommands } from "./editor-toolbar-model.js";

describe("format command discovery", () => {
  beforeEach(() => {
    vi.stubGlobal("navigator", { platform: "Win32" });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  it("finds both heading and list commands for the shared demotion alias", () => {
    expect(
      filterCommands(createFormattingCommands(vi.fn(), false), "降级").map(
        ({ id }) => id,
      ),
    ).toEqual(["format-demoteHeading", "format-indentList"]);
  });
  it.each([
    ["无序列表", "bulletList"],
    ["有序列表", "orderedList"],
    ["任务列表", "taskList"],
    ["待办", "taskList"],
    ["标题3", "heading3"],
    ["3级标题", "heading3"],
    ["H3", "heading3"],
    ["三级标题", "heading3"],
    ["围栏代码块", "codeBlock"],
    ["CTRL B", "bold"],
    ["文字 italic", "italic"],
    ["清除格式", "clearStyles"],
    ["clear format", "clearStyles"],
    ["Mermaid", "diagram"],
    ["流程图", "diagram"],
    ["时序图", "diagram"],
    ["gantt", "diagram"],
    ["插入 footnote", "footnote"],
    ["注脚", "footnote"],
    ["脚注跳转", "footnoteNavigate"],
    ["返回引用", "footnoteNavigate"],
    ["footnote jump", "footnoteNavigate"],
    ["子列表", "indentList"],
    ["上一级", "outdentList"],
    ["lift list", "outdentList"],
    ["硬换行", "hardBreak"],
    ["hard line break", "hardBreak"],
    ["导出换行", "hardBreak"],
    ["文档信息", "documentInfo"],
    ["元数据", "documentInfo"],
    ["front matter", "documentInfo"],
    ["封面", "documentInfo"],
  ])("finds %s as %s", (query, command) => {
    const results = filterCommands(
      createFormattingCommands(vi.fn(), false),
      query,
    );
    expect(results.map(({ id }) => id)).toEqual([`format-${command}`]);
  });

  it("keeps shortcut hints and availability with the actual command", () => {
    const run = vi.fn();
    const [command] = filterCommands(
      createFormattingCommands(run, true),
      "标题3",
    );
    if (command === undefined) throw new Error("Heading command was not found");
    expect(command.disabled).toBe(true);
    expect(command.shortcut).toBe("Ctrl/⌘ 3");
    command.run();
    expect(run).toHaveBeenCalledExactlyOnceWith("heading3");
  });
  it("exposes both footnote operations and allows navigation in a read-only document", () => {
    const commands = filterCommands(
      createFormattingCommands(vi.fn(), true, false),
      "footnote",
    );
    expect(commands.map((command) => command.id)).toEqual([
      "format-footnote",
      "format-footnoteNavigate",
    ]);
    expect(commands.map((command) => command.disabled)).toEqual([true, false]);
    expect(commands[1]!.label).toBe("定位：跳转脚注 / 返回正文");
  });
});
