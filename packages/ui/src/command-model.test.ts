import { describe, expect, it } from "vitest";
import {
  filterCommands,
  preferredCommand,
  type AppCommand,
} from "./command-model.js";
describe("command search", () => {
  const commands: readonly AppCommand[] = [
    {
      id: "save",
      label: "文件：保存",
      keywords: "save file",
      disabled: true,
      run: () => {},
    },
    { id: "bold", label: "格式：粗体", keywords: "bold format", run: () => {} },
  ];
  it("supports Chinese labels and multiple case-insensitive English terms without hiding unavailable actions", () => {
    expect(filterCommands(commands, "保存").map(({ id }) => id)).toEqual([
      "save",
    ]);
    expect(
      filterCommands(commands, " FORMAT bold ").map(({ id }) => id),
    ).toEqual(["bold"]);
    expect(filterCommands(commands, "")).toHaveLength(2);
    expect(filterCommands(commands, "missing")).toEqual([]);
  });

  const formattingCommands: readonly AppCommand[] = [
    {
      id: "delete",
      label: "编辑：删除样式范围",
      keywords: "粗体 bold",
      run: () => {},
    },
    { id: "clear", label: "格式：清除粗体", run: () => {} },
    { id: "extend", label: "格式：粗体设置", run: () => {} },
    { id: "bold", label: "格式：粗体", shortcut: "Ctrl/⌘ B", run: () => {} },
  ];

  it("orders an exact title, title prefix, label match and alias in that order", () => {
    expect(
      filterCommands(formattingCommands, "粗体").map(({ id }) => id),
    ).toEqual(["bold", "extend", "clear", "delete"]);
  });

  it.each(["格式: 粗体", "格式：粗体", "格式 粗体", "粗体 格式"])(
    "prioritizes the scoped command for %s",
    (query) => {
      expect(filterCommands(formattingCommands, query)[0]?.id).toBe("bold");
    },
  );

  it("keeps catalog order for empty queries and within a category", () => {
    expect(filterCommands(formattingCommands, "  ")).toEqual(
      formattingCommands,
    );
    expect(
      filterCommands(formattingCommands, "格式").map(({ id }) => id),
    ).toEqual(["clear", "extend", "bold"]);
  });

  it("does not automatically choose a different command when the exact title is disabled", () => {
    const disabled = { ...formattingCommands[3]!, disabled: true };
    const results = filterCommands([formattingCommands[0]!, disabled], "粗体");
    expect(results.map(({ id }) => id)).toEqual(["bold", "delete"]);
    expect(preferredCommand(results, "粗体")).toBe(disabled);
    expect(preferredCommand(results, "bold")?.id).toBe("delete");
  });
});
