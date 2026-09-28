import { describe, expect, it } from "vitest";
import { filterCommands, type AppCommand } from "./command-model.js";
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
});
