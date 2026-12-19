import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTableCommands, tableActions } from "./editor-toolbar-model.js";
import { filterCommands } from "./command-model.js";
import {
  describeUnavailableCommand,
  type CommandAvailabilityContext,
} from "./command-availability.js";
const ready: CommandAvailabilityContext = {
  busy: false,
  recoveryReady: true,
  readOnly: false,
  nativeAvailable: true,
  pdfAvailable: true,
  documentSaved: true,
  standby: false,
};
describe("table command search", () => {
  beforeEach(() => {
    vi.stubGlobal("navigator", { platform: "Win32" });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  it.each([
    ["上方插入行", "addRowBefore"],
    ["insert row below", "addRowAfter"],
    ["delete row", "deleteRow"],
    ["删除所选行", "deleteSelectedRows"],
    ["duplicate data row", "duplicateRow"],
    ["move row up", "moveRowUp"],
    ["move row down", "moveRowDown"],
    ["insert column before", "addColumnBefore"],
    ["insert column after", "addColumnAfter"],
    ["删除列", "deleteColumn"],
    ["删除所选列", "deleteSelectedColumns"],
    ["move column left", "moveColumnLeft"],
    ["move column right", "moveColumnRight"],
    ["按当前列升序", "sortColumnAscending"],
    ["sort column descending", "sortColumnDescending"],
    ["对齐管道线", "formatTableSource"],
    ["align default", "alignDefault"],
    ["align left", "alignLeft"],
    ["align center", "alignCenter"],
    ["align right", "alignRight"],
    ["Ctrl Shift Backspace", "deleteRow"],
  ])(
    "finds %s and dispatches the corresponding table action",
    (query, name) => {
      const run = vi.fn();
      const commands = createTableCommands(run, false, {
        table: Object.fromEntries(tableActions.map((a) => [a.command, true])),
      });
      const matches = filterCommands(commands, query);
      const related =
        name === "deleteRow" && query === "delete row"
          ? ["table-deleteSelectedRows"]
          : name === "deleteColumn"
            ? ["table-deleteSelectedColumns"]
            : [];
      expect(matches.map((c) => c.id)).toEqual([`table-${name}`, ...related]);
      expect(matches[0]!.disabled).toBe(false);
      matches[0]!.run();
      expect(run).toHaveBeenCalledExactlyOnceWith(
        name,
        tableActions.find((a) => a.command === name)!.label,
      );
    },
  );
  it("explains missing context, header and edge boundaries, with global protection taking priority", () => {
    const missing = createTableCommands(vi.fn(), false);
    expect(missing).toHaveLength(18);
    expect(missing.every((c) => c.disabled)).toBe(true);
    expect(describeUnavailableCommand(missing[0]!, ready)).toBe(
      "先将光标放入表格单元格",
    );
    const boundary = createTableCommands(vi.fn(), false, {
      table: {
        deleteRow: false,
        duplicateRow: false,
        moveColumnRight: false,
        deleteColumn: false,
      },
    });
    for (const id of [
      "deleteRow",
      "duplicateRow",
      "moveColumnRight",
      "deleteColumn",
    ]) {
      const command = boundary.find((c) => c.id === `table-${id}`)!;
      expect(describeUnavailableCommand(command, ready)).toBe(
        command.disabledReason,
      );
      expect(
        describeUnavailableCommand(command, { ...ready, readOnly: true }),
      ).toBe("当前文档只读");
      expect(
        describeUnavailableCommand(command, {
          ...ready,
          readOnly: true,
          busy: true,
        }),
      ).toBe("正在处理操作，请稍候");
      expect(
        describeUnavailableCommand(command, { ...ready, recoveryReady: false }),
      ).toBe("正在恢复文档，请稍候");
    }
    expect(
      createTableCommands(vi.fn(), true, { table: { alignLeft: true } }).every(
        (c) => c.disabled,
      ),
    ).toBe(true);
  });
});
