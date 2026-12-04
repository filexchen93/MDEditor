import { EditorSelection, EditorState, StateEffect } from "@codemirror/state";
import { describe, expect, it, vi } from "vitest";
import { createSourceEditorState } from "./source-editor.js";
import { getMarkdownFormattingContext } from "./formatting-context.js";
import {
  createTableEditTransaction,
  createTableSelectionClear,
  getTableEditAvailability,
  tableCellRange,
  type TableCellOwner,
} from "./table.js";

const text = "Before\n\n| A | B | C |\n| --- | --- | --- |\n| short |\n\nAfter";
function setup(row = 1, column = 2) {
  let state = createSourceEditorState({ text });
  const owner = {
    from: state.doc.line(3).from,
    to: state.doc.line(5).to,
    row,
    column,
  };
  const cell = tableCellRange(state, owner.from, owner.to, row, column)!;
  state = state.update({
    selection: EditorSelection.single(cell.from, cell.to),
  }).state;
  return { state, owner };
}
describe("table shell command targeting", () => {
  it("clears table selections without altering other cells or the delimiter line", () => {
    const authored =
      "A | B | C\r\n:---- | -----: | :------:\r\nfirst | **second** | third\r\n| short |\r\n\r\nAfter";
    let state = createSourceEditorState({
      text: authored,
      lineSeparator: "\r\n",
    });
    const owner = {
      from: 0,
      to: state.doc.line(4).to,
      row: 2,
      anchorRow: 0,
      column: 0,
      anchorColumn: 2,
      selecting: true,
    };
    state = state.update({
      selection: { anchor: state.doc.line(4).from + 2 },
    }).state;
    const changed = state.update(
      createTableSelectionClear(state, owner)!,
    ).state;
    expect(changed.sliceDoc()).toBe(
      "| |  | |\r\n:---- | -----: | :------:\r\n| |  | |\r\n|  |\r\n\r\nAfter",
    );
    expect(
      tableCellRange(changed, owner.from, changed.doc.line(4).to, 2, 2)
        ?.missing,
    ).toBe(true);
    expect(
      createTableSelectionClear(state, { ...owner, anchorColumn: 5 }),
    ).toBeNull();
    expect(
      createTableSelectionClear(changed, {
        ...owner,
        to: changed.doc.line(4).to,
      }),
    ).toEqual({});
  });
  it("bounds feedback reads to header, delimiter and owned line in a large table", () => {
    const large =
      "| A | B | C |\n| --- | --- | --- |\n" +
      "| row | value | third |\n".repeat(1000);
    let state = createSourceEditorState({ text: large });
    const owner = { from: 0, to: state.doc.line(1002).to, row: 500, column: 1 };
    const line = state.doc.line(502);
    state = state.update({
      selection: EditorSelection.cursor(line.from + 10),
    }).state;
    const reads = vi.spyOn(state.doc, "sliceString");
    expect(getTableEditAvailability(state, owner).moveColumnLeft).toBe(true);
    expect(reads.mock.calls.length).toBeGreaterThan(0);
    expect(
      reads.mock.calls.every(
        ([from, to]) => (to ?? state.doc.length) - from < 100,
      ),
    ).toBe(true);
    reads.mockRestore();
  });
  it("aligns an omitted third cell instead of the authored first column", () => {
    const { state, owner } = setup();
    expect(getMarkdownFormattingContext(state, owner).table.alignCenter).toBe(
      true,
    );
    const spec = createTableEditTransaction(state, "alignCenter", owner)!;
    expect(state.update(spec).state.doc.toString()).toBe(
      text.replace("| --- | --- | --- |", "| --- | --- | :---: |"),
    );
  });
  it("batch aligns only selected delimiter cells with their authored spacing and line endings", () => {
    const text =
      "Before\r\n\r\n| A | B | C |\r\n|  :---- | -----  |  ------: |\r\n| short |\r\n\r\nAfter";
    let state = createSourceEditorState({ text, lineSeparator: "\r\n" });
    const owner = {
      from: state.doc.line(3).from,
      to: state.doc.line(5).to,
      row: 1,
      column: 1,
      anchorColumn: 2,
      selecting: true,
    };
    const cell = tableCellRange(
      state,
      owner.from,
      owner.to,
      owner.row,
      owner.column,
    )!;
    state = state.update({
      selection: EditorSelection.cursor(cell.from),
    }).state;
    const aligned = state.update(
      createTableEditTransaction(state, "alignCenter", owner)!,
    ).state;
    expect(aligned.sliceDoc()).toBe(
      text.replace(
        "|  :---- | -----  |  ------: |",
        "|  :---- | :-----:  |  :------: |",
      ),
    );
    expect(aligned.selection.main.head).toBe(aligned.doc.line(5).to);
    expect(
      createTableEditTransaction(state, "alignCenter", {
        ...owner,
        anchorColumn: 3,
      }),
    ).toBeNull();
  });
  it("moves an omitted column together with its header, then focuses its new position", () => {
    const { state, owner } = setup();
    const changed = state.update(
      createTableEditTransaction(state, "moveColumnLeft", owner)!,
    ).state;
    expect(changed.doc.toString()).toBe(
      "Before\n\n| A | C | B |\n| --- | --- | --- |\n| short |  |  |\n\nAfter",
    );
    expect(changed.selection.main.head).toBe(
      tableCellRange(changed, owner.from, changed.doc.line(5).to, 1, 1)!.from,
    );
  });
  it("deletes selected data lines without recasting surviving nested lines or CRLF", () => {
    const authored =
      "> | A | B |\r\n> | ----- | :----: |\r\n> | keep  | bold |\r\n> | first | b |\r\n> | second |  c |\r\n\r\nAfter";
    let state = createSourceEditorState({
      text: authored,
      lineSeparator: "\r\n",
    });
    const owner = {
      from: state.doc.line(1).from + 2,
      to: state.doc.line(5).to,
      row: 2,
      anchorRow: 3,
      column: 1,
      selecting: true,
    };
    state = state.update({
      selection: { anchor: state.doc.line(4).from + 12 },
    }).state;
    expect(getTableEditAvailability(state, owner).deleteSelectedRows).toBe(
      true,
    );
    const changed = state.update(
      createTableEditTransaction(state, "deleteSelectedRows", owner)!,
    ).state;
    expect(changed.sliceDoc()).toBe(
      "> | A | B |\r\n> | ----- | :----: |\r\n> | keep  | bold |\r\n\r\nAfter",
    );
    expect(
      changed.doc.sliceString(
        changed.selection.main.head,
        changed.selection.main.head + 4,
      ),
    ).toBe("bold");
    const includesHeader = { ...owner, anchorRow: 0 };
    expect(
      getTableEditAvailability(state, includesHeader).deleteSelectedRows,
    ).toBe(false);
    expect(
      createTableEditTransaction(state, "deleteSelectedRows", includesHeader),
    ).toBeNull();
  });
  it("deletes selected columns and preserves surviving padding, escaped pipes and omitted cells", () => {
    const authored =
      "| A | B | C | D |\n|  :---- | ----- | ---: |  :--------: |\n| a\\|b  | first | second | last  |\n| short  |";
    let state = createSourceEditorState({ text: authored });
    const owner = {
      from: 0,
      to: state.doc.length,
      row: 2,
      column: 2,
      anchorColumn: 1,
      selecting: true,
    };
    state = state.update({ selection: { anchor: state.doc.line(4).to } }).state;
    expect(getTableEditAvailability(state, owner).deleteSelectedColumns).toBe(
      true,
    );
    const changed = state.update(
      createTableEditTransaction(state, "deleteSelectedColumns", owner)!,
    ).state;
    expect(changed.sliceDoc()).toBe(
      "| A | D |\n|  :---- |  :--------: |\n| a\\|b  | last  |\n| short  |",
    );
    expect(changed.selection.main.head).toBe(changed.doc.line(4).to);
    expect(
      createTableEditTransaction(state, "deleteSelectedColumns", {
        ...owner,
        anchorColumn: 9,
      }),
    ).toBeNull();
  });
  it("keeps a short data line when all of its authored cells are in the deleted columns", () => {
    const authored =
      "A | B | C\n:---- | --- | ----:\n| only |\nleft | mid |  last  ";
    let state = createSourceEditorState({ text: authored });
    const owner = {
      from: 0,
      to: state.doc.length,
      row: 1,
      column: 0,
      anchorColumn: 1,
      selecting: true,
    };
    state = state.update({
      selection: { anchor: state.doc.line(3).from + 2 },
    }).state;
    const changed = state.update(
      createTableEditTransaction(state, "deleteSelectedColumns", owner)!,
    ).state;
    expect(changed.sliceDoc()).toBe("| C|\n| ----:|\n|  |\n|  last  |");
    expect(tableCellRange(changed, 0, changed.doc.length, 2, 0)?.text).toBe(
      "last",
    );
    expect(
      getTableEditAvailability(state, { ...owner, anchorColumn: 2 })
        .deleteSelectedColumns,
    ).toBe(false);
  });
  it("keeps Markdown such as a quote marker inside a cell when deleting preceding columns", () => {
    const authored =
      "A | B | C | D\n--- | --- | --- | ---\nfirst | second | > literal | next\n\nAfter";
    let state = createSourceEditorState({ text: authored });
    const owner = {
      from: 0,
      to: state.doc.line(3).to,
      row: 1,
      column: 0,
      anchorColumn: 1,
      selecting: true,
    };
    state = state.update({
      selection: { anchor: state.doc.line(3).from },
    }).state;
    const changed = state.update(
      createTableEditTransaction(state, "deleteSelectedColumns", owner)!,
    ).state;
    expect(tableCellRange(changed, 0, changed.doc.line(3).to, 1, 0)?.text).toBe(
      "> literal",
    );
    expect(changed.sliceDoc()).toBe(
      "| C | D\n| --- | ---\n| > literal | next\n\nAfter",
    );
  });
  it("aligns backward text selections with or without a validated preview cell owner", () => {
    const { state: base, owner } = setup(1, 0);
    const cell = tableCellRange(base, owner.from, owner.to, 1, 0)!;
    const state = base.update({
      selection: EditorSelection.single(cell.to, cell.from),
    }).state;
    expect(getTableEditAvailability(state)).toEqual({
      alignDefault: true,
      alignLeft: true,
      alignCenter: true,
      alignRight: true,
      formatTableSource: true,
    });
    expect(getTableEditAvailability(state, owner).addRowAfter).toBe(true);
    const changed = state.update(
      createTableEditTransaction(state, "alignRight", owner)!,
    ).state;
    expect(changed.selection.main.anchor).toBeGreaterThan(
      changed.selection.main.head,
    );
    expect(
      changed.sliceDoc(changed.selection.main.from, changed.selection.main.to),
    ).toBe("short");
    const sourceChange = state.update(
      createTableEditTransaction(state, "alignRight")!,
    ).state;
    expect(sourceChange.doc.eq(changed.doc)).toBe(true);
    expect(sourceChange.selection.eq(changed.selection)).toBe(true);
  });
  it.each([
    { from: -1 },
    { from: 0 },
    { to: text.length + 1 },
    { row: -1 },
    { row: 2 },
    { column: -1 },
    { column: 3 },
    { row: 0.5 },
    { column: NaN },
    { from: 1.5 },
  ])(
    "rejects stale or invalid ownership %j without falling back to another cell",
    (delta) => {
      const { state, owner } = setup();
      const invalid: TableCellOwner = { ...owner, ...delta };
      expect(getTableEditAvailability(state, invalid)).toEqual({});
      expect(
        createTableEditTransaction(state, "deleteColumn", invalid),
      ).toBeNull();
    },
  );
  it("rejects an owner when the actual selection belongs to a different cell", () => {
    const { state, owner } = setup(1, 0);
    expect(getTableEditAvailability(state, { ...owner, column: 2 })).toEqual(
      {},
    );
  });
  it("rejects cross-cell and multiple ranges rather than guessing a target", () => {
    const { state: base, owner } = setup();
    const state = base.update({
      effects: StateEffect.appendConfig.of(
        EditorState.allowMultipleSelections.of(true),
      ),
    }).state;
    const header = state.doc.line(3);
    for (const selection of [
      EditorSelection.single(header.from, state.selection.main.head),
      EditorSelection.create([
        EditorSelection.cursor(header.from),
        state.selection.main,
      ]),
    ]) {
      const selected = state.update({ selection }).state;
      expect(
        createTableEditTransaction(selected, "deleteColumn", owner),
      ).toBeNull();
    }
  });
  it("keeps header and last-column boundaries and read-only protection", () => {
    const { state, owner } = setup(0, 2);
    const availability = getTableEditAvailability(state, owner);
    expect(availability).toMatchObject({
      deleteRow: false,
      moveRowUp: false,
      moveRowDown: false,
      moveColumnRight: false,
      moveColumnLeft: true,
    });
    const readonly = createSourceEditorState({ text, readOnly: true }).update({
      selection: state.selection,
    }).state;
    expect(getTableEditAvailability(readonly, owner)).toEqual({});
    expect(createTableEditTransaction(readonly, "alignLeft", owner)).toBeNull();
  });
  it("recognizes the source end of a short last row without crossing a physical line", () => {
    const { state } = setup();
    expect(getTableEditAvailability(state).addRowAfter).toBe(true);
    const next = state.update({
      selection: EditorSelection.cursor(state.doc.line(6).from),
    }).state;
    expect(getTableEditAvailability(next)).toEqual({});
  });
});
