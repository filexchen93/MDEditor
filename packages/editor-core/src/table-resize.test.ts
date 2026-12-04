import { redo, undo, undoDepth } from "@codemirror/commands";
import { EditorSelection, EditorState, StateEffect } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { createSourceEditorState } from "./source-editor.js";
import { editPreviewCell, previewCellState } from "./table-preview.js";
import {
  canResizeTable,
  createTableResizeSelectionRestore,
  createTableResizeTransaction,
  getTableResizeImpact,
  prepareTableResize,
  validTableResizeSize,
} from "./table-resize.js";

function stateAt(
  text: string,
  needle = "中文🙂",
  reverse = false,
  lineSeparator: "\n" | "\r\n" = "\n",
) {
  const state = createSourceEditorState({
    text: text.replaceAll("\n", lineSeparator),
    lineSeparator,
  });
  const at = text.indexOf(needle);
  return state.update({
    selection: reverse
      ? EditorSelection.range(at + 2, at + 1)
      : EditorSelection.cursor(at + 1),
  }).state;
}
function prepared(state: EditorState) {
  const target = prepareTableResize(state);
  if (!target) throw new Error("Expected a parsed table target");
  return target;
}
const rows = [
  "| 名称  | 数量 | 说明 |  ",
  "| :-----\t| ---: | --- |",
  "| 中文🙂  | 12 | [链](https://example.com) |",
  "| 尾行 |",
];
function fixture(prefix: string, lines = rows) {
  const continuation = prefix.replace("- ", "  ");
  return (
    "\uFEFF前文\n\n" +
    lines
      .map((row, index) => (index === 0 ? prefix : continuation) + row)
      .join("\n") +
    "\n\n后文\n"
  );
}

describe("prepared table resizing", () => {
  for (const [name, prefix] of [
    ["root", ""],
    ["quote", "> "],
    ["list", "- "],
    ["quote-list", "> - "],
  ] as const) {
    for (const lineBreak of ["\n", "\r\n"] as const) {
      it(`expands ${name} with ${JSON.stringify(lineBreak)} without rewriting retained cells and undoes once`, () => {
        const source = fixture(prefix);
        let state = stateAt(source, "中文🙂", true, lineBreak);
        const before = state,
          target = prepared(state);
        expect([target.columns, target.rows]).toEqual([3, 2]);
        expect(canResizeTable(state)).toBe(true);
        expect(getTableResizeImpact(target, { columns: 4, rows: 4 })).toEqual({
          removedRows: 0,
          removedColumns: 0,
          nonEmptyCells: 0,
        });
        const spec = createTableResizeTransaction(state, target, {
          columns: 4,
          rows: 4,
        });
        expect(spec).not.toBeNull();
        state = state.update(spec!).state;
        const expected = fixture(prefix, [
          "| 名称  | 数量 | 说明 |  |  ",
          "| :-----\t| ---: | --- | --- |",
          rows[2]!,
          rows[3]!,
          "|  |  |  |  |",
          "|  |  |  |  |",
        ]);
        expect(state.doc.toString()).toBe(expected);
        expect(state.lineBreak).toBe(lineBreak);
        expect(state.selection.main.anchor).toBe(
          expected.indexOf("中文🙂") + 2,
        );
        expect(state.selection.main.head).toBe(expected.indexOf("中文🙂") + 1);
        expect(undoDepth(state)).toBe(1);
        expect(
          undo({
            state,
            dispatch: (tr) => {
              state = tr.state;
            },
          }),
        ).toBe(true);
        expect(state.doc.toString()).toBe(source);
        expect(state.selection.eq(before.selection)).toBe(true);
        expect(
          redo({
            state,
            dispatch: (tr) => {
              state = tr.state;
            },
          }),
        ).toBe(true);
        expect(state.doc.toString()).toBe(expected);
      });
      it(`shrinks ${name} with ${JSON.stringify(lineBreak)} and counts removed content once`, () => {
        const source = fixture(prefix),
          state = stateAt(source, "中文🙂", true, lineBreak),
          target = prepared(state);
        expect(getTableResizeImpact(target, { columns: 2, rows: 1 })).toEqual({
          removedRows: 1,
          removedColumns: 1,
          nonEmptyCells: 3,
        });
        const result = state.update(
          createTableResizeTransaction(state, target, { columns: 2, rows: 1 })!,
        ).state;
        const expected = fixture(prefix, [
          "| 名称  | 数量 |  ",
          "| :-----\t| ---: |",
          "| 中文🙂  | 12 |",
        ]);
        expect(result.doc.toString()).toBe(expected);
        expect(result.selection.main.anchor).toBe(
          expected.indexOf("中文🙂") + 2,
        );
        expect(result.selection.main.head).toBe(expected.indexOf("中文🙂") + 1);
      });
    }
  }
  it("keeps existing implicit and extra body cells on expansion", () => {
    const source =
      "| 名称 | 数量 |\n| --- | ---: |\n| 中文🙂 |\n| 有值 | 2 | 原有额外 | 未显示 |";
    const state = stateAt(source),
      target = prepared(state);
    expect(
      getTableResizeImpact(target, { columns: 3, rows: 2 })?.nonEmptyCells,
    ).toBe(0);
    const next = state.update(
      createTableResizeTransaction(state, target, { columns: 3, rows: 2 })!,
    ).state;
    expect(next.doc.toString()).toBe(
      "| 名称 | 数量 |  |\n| --- | ---: | --- |\n| 中文🙂 |\n| 有值 | 2 | 原有额外 | 未显示 |",
    );
  });
  it("counts hidden extra cells removed by column shrink", () => {
    const state = stateAt(
        "| 名称 | 数量 |\n| --- | --- |\n| 中文🙂 | 2 | 额外 |",
      ),
      target = prepared(state);
    expect(getTableResizeImpact(target, { columns: 1, rows: 1 })).toEqual({
      removedRows: 0,
      removedColumns: 1,
      nonEmptyCells: 3,
    });
    expect(
      state
        .update(
          createTableResizeTransaction(state, target, { columns: 1, rows: 1 })!,
        )
        .newDoc.toString(),
    ).toBe("| 名称 |\n| --- |\n| 中文🙂 |");
  });
  it("can remove all data rows while retaining header and delimiter", () => {
    let state = stateAt(fixture(""), "尾行");
    const target = prepared(state);
    state = state.update(
      createTableResizeTransaction(state, target, { columns: 2, rows: 0 })!,
    ).state;
    const expected = fixture("", ["| 名称  | 数量 |  ", "| :-----\t| ---: |"]);
    expect(state.doc.toString()).toBe(expected);
    expect(state.doc.lineAt(state.selection.main.head).text).toContain("名称");
  });
  it("expands a header-only table without overlapping delimiter and row insertions", () => {
    const state = stateAt("名称 | 数量\n------ | ---:\n\n后文", "名称"),
      target = prepared(state);
    expect(
      state
        .update(
          createTableResizeTransaction(state, target, { columns: 3, rows: 1 })!,
        )
        .newDoc.toString(),
    ).toBe("名称 | 数量 |  |\n------ | ---: | ---\n|  |  |  |\n\n后文");
  });
  it("retains an empty final kept column in rows without outer pipes", () => {
    const state = stateAt(
        "名称 |  | 删除\n----- | --- | ---\n中文🙂 |  | 内容",
      ),
      target = prepared(state);
    const resized = state
      .update(
        createTableResizeTransaction(state, target, { columns: 2, rows: 1 })!,
      )
      .newDoc.toString();
    expect(resized).toBe("名称 |  |\n----- | --- \n中文🙂 |  |");
  });
  it("does not rewrite matching sizes or add history", () => {
    const state = stateAt(fixture("")),
      target = prepared(state),
      result = state.update(
        createTableResizeTransaction(state, target, { columns: 3, rows: 2 })!,
      );
    expect(result.docChanged).toBe(false);
    expect(result.newSelection.eq(state.selection)).toBe(true);
    expect(undoDepth(result.state)).toBe(0);
  });
  it("maps outside carets and restores all captured selections after modal focus", () => {
    const source = fixture("");
    let state = stateAt(source);
    state = state.update({
      effects: StateEffect.appendConfig.of(
        EditorState.allowMultipleSelections.of(true),
      ),
    }).state;
    state = state.update({
      selection: EditorSelection.create(
        [
          EditorSelection.cursor(1),
          EditorSelection.range(
            source.indexOf("中文🙂") + 2,
            source.indexOf("中文🙂") + 1,
          ),
          EditorSelection.cursor(source.indexOf("后文") + 1),
        ],
        1,
      ),
    }).state;
    const target = prepared(state),
      original = state.selection;
    const moved = state.update({ selection: EditorSelection.cursor(0) }).state;
    const restored = moved.update(
      createTableResizeSelectionRestore(moved, target)!,
    ).state;
    expect(restored.selection.eq(original)).toBe(true);
    const transaction = createTableResizeTransaction(moved, target, {
      columns: 4,
      rows: 2,
    })!;
    const result = moved.update(transaction);
    expect(result.newSelection.ranges).toHaveLength(3);
    expect(result.newSelection.mainIndex).toBe(1);
    expect(result.newSelection.ranges[0]!.head).toBe(1);
    expect(result.newSelection.ranges[2]!.head).toBe(
      result.newDoc.toString().indexOf("后文") + 1,
    );
  });
  it.each([
    { columns: 0, rows: 1 },
    { columns: 201, rows: 1 },
    { columns: 1.5, rows: 1 },
    { columns: 1, rows: -1 },
    { columns: 1, rows: 2001 },
    { columns: 1, rows: NaN },
  ])("rejects invalid dimensions %j without a change", (size) => {
    const state = stateAt(fixture("")),
      target = prepared(state);
    expect(validTableResizeSize(size)).toBe(false);
    expect(getTableResizeImpact(target, size)).toBeNull();
    expect(createTableResizeTransaction(state, target, size)).toBeNull();
  });
  it("rejects stale document snapshots, including edits outside the table", () => {
    const state = stateAt(fixture("")),
      target = prepared(state),
      changed = state.update({ changes: { from: 0, insert: "新" } }).state;
    expect(
      createTableResizeTransaction(changed, target, { columns: 4, rows: 3 }),
    ).toBeNull();
    expect(createTableResizeSelectionRestore(changed, target)).toBeNull();
  });
  it("does not prepare outside tables, across blocks, or in read-only documents", () => {
    const source = fixture("");
    const state = stateAt(source);
    expect(
      prepareTableResize(
        state.update({
          selection: EditorSelection.range(0, source.indexOf("中文🙂") + 2),
        }).state,
      ),
    ).toBeNull();
    expect(
      prepareTableResize(
        createSourceEditorState({ text: source, readOnly: true }),
      ),
    ).toBeNull();
    expect(
      prepareTableResize(createSourceEditorState({ text: "普通正文" })),
    ).toBeNull();
  });
  it("preserves an explicit implicit-cell target while ordinary changes still infer the real source cell", () => {
    const text = "| H | N | K |\n| --- | --- | --- |\n尾行 | 20";
    const cell = { from: 0, to: text.length, row: 1, column: 2 };
    let state = createSourceEditorState({ text }).update({
      selection: { anchor: text.length },
      effects: StateEffect.appendConfig.of(previewCellState),
    }).state;
    state = state.update({ effects: editPreviewCell.of(cell) }).state;
    const target = prepareTableResize(state, cell)!;
    const transaction = createTableResizeTransaction(state, target, {
      columns: 4,
      rows: 1,
    })!;
    const changes = state.changes(transaction.changes ?? []);
    expect(
      state
        .update({
          ...transaction,
          effects: editPreviewCell.of({
            ...cell,
            to: changes.mapPos(cell.to, 1),
          }),
        })
        .state.field(previewCellState),
    ).toMatchObject({ row: 1, column: 2 });
    expect(
      state.update(transaction).state.field(previewCellState),
    ).toMatchObject({ row: 1, column: 1 });
  });
});
