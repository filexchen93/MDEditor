import { redo, undo, undoDepth } from "@codemirror/commands";
import { EditorSelection, EditorState, StateEffect } from "@codemirror/state";
import { describe, expect, it } from "vitest";

import { createSourceEditorState } from "./source-editor.js";
import {
  createTableEditTransaction,
  createTableCellEdit,
  createTableRangePaste,
  createTableReorder,
  getTableEditAvailability,
  tableCellRange,
  parseGfmTable,
  serializeGfmTable,
  type TableEditCommand,
} from "./table.js";
import { tableSortOrder } from "./table-sort.js";

function edit(
  text: string,
  command: TableEditCommand,
  needle: string,
  lineSeparator: "\n" | "\r\n" = "\n",
) {
  let state = createSourceEditorState({
    text,
    lineSeparator,
    mode: "source",
  });
  const normalizedText = state.doc.toString();
  state = state.update({
    selection: {
      anchor: normalizedText.indexOf(needle) + Math.max(0, needle.length - 1),
    },
  }).state;
  const transaction = createTableEditTransaction(state, command);
  if (transaction === null) throw new Error(`command ${command} was rejected`);
  return state.update(transaction).state;
}

describe("GFM table model", () => {
  it("sorts displayed numeric keys stably while moving exact quoted rows and their selection", () => {
    const rows = [
      "> |高|  10 |  ",
      "> | 小\\|项 | **-2.25** |",
      "> | 甲 | [2](https://example.test/99) |",
      "> | 同 | `2` |",
      "> | 空 |",
    ];
    const header =
      "前文\r\n\r\n> | 项目  | 数量 |\r\n> | :--------- | ----: |\r\n";
    const tail = "\r\n\r\n后文";
    const original = header + rows.join("\r\n") + tail;
    const initial = createSourceEditorState({
      text: original,
      lineSeparator: "\r\n",
    });
    const start = initial.doc.toString().indexOf("10");
    const state = initial.update({
      selection: EditorSelection.single(start + 2, start),
    }).state;
    expect(getTableEditAvailability(state).sortColumnAscending).toBe(true);
    const transaction = createTableEditTransaction(
      state,
      "sortColumnAscending",
    );
    expect(transaction).not.toBeNull();
    let next = state.update(transaction!).state;
    expect(next.sliceDoc()).toBe(
      header +
        [rows[1], rows[2], rows[3], rows[0], rows[4]].join("\r\n") +
        tail,
    );
    const selection = next.selection.main;
    expect(next.sliceDoc(selection.from, selection.to)).toBe("10");
    expect(selection.anchor).toBe(selection.head + 2);
    expect(next.doc.lineAt(selection.head).text).toBe(rows[0]);
    expect(
      undo({
        state: next,
        dispatch: (value) => {
          next = value.state;
        },
      }),
    ).toBe(true);
    expect(next.sliceDoc()).toBe(original);
    expect(next.selection.eq(state.selection)).toBe(true);
  });

  it("sorts signed and large decimals exactly, orders natural text, and keeps blanks at the end", () => {
    const keys = [
      "",
      "9007199254740993",
      "-2",
      "2.0",
      "2",
      "1,001",
      "-2.1",
      "项目10",
      "项目2",
      "9007199254740992",
      "",
    ];
    expect(tableSortOrder(keys, false)).toEqual([
      6, 2, 3, 4, 5, 9, 1, 8, 7, 0, 10,
    ]);
    expect(tableSortOrder(keys, true)).toEqual([
      1, 9, 5, 3, 4, 2, 6, 7, 8, 0, 10,
    ]);
  });

  it("keeps the header selection and leaves an already sorted table out of undo history", () => {
    const text = "| 项目 | 数值 |\n| --- | --- |\n| 甲 | 1 |\n| 乙 | 2 |";
    const initial = createSourceEditorState({ text });
    const state = initial.update({
      selection: EditorSelection.cursor(text.indexOf("数值")),
    }).state;
    const transaction = createTableEditTransaction(
      state,
      "sortColumnAscending",
    );
    expect(transaction).not.toBeNull();
    const next = state.update(transaction!).state;
    expect(next.sliceDoc()).toBe(text);
    expect(next.selection.eq(state.selection)).toBe(true);
    expect(undoDepth(next)).toBe(0);
  });

  it("rejects sorting a separator, multiple cells, a single data row or a read-only table", () => {
    const text = "| A | B |\n| --- | --- |\n| row1 | 2 |\n| row2 | 1 |";
    for (const [source, from, to, readOnly] of [
      [text, text.indexOf("---"), text.indexOf("---"), false],
      [text, text.indexOf("row1"), text.indexOf("2") + 1, false],
      [text.split("\n").slice(0, 3).join("\n"), 2, 2, false],
      [text, 2, 2, true],
    ] as const) {
      const state = createSourceEditorState({ text: source, readOnly }).update({
        selection: EditorSelection.single(from, to),
      }).state;
      expect(getTableEditAvailability(state).sortColumnAscending).not.toBe(
        true,
      );
      expect(
        createTableEditTransaction(state, "sortColumnAscending"),
      ).toBeNull();
    }
  });

  it("reorders whole rows and columns without separating alignment or surrounding text", () => {
    let state = createSourceEditorState({
      text: "前文\n\n| A | B |\n| :--- | ---: |\n| 一 | 1 |\n| 二 | 2 |\n\n后文",
    });
    const from = state.doc.line(3).from;
    let to = state.doc.line(6).to;
    state = state.update(
      createTableReorder(state, from, to, "row", 1, 2)!,
    ).state;
    to = state.doc.line(6).to;
    state = state.update(
      createTableReorder(state, from, to, "column", 0, 1)!,
    ).state;
    expect(state.doc.toString()).toBe(
      "前文\n\n| B | A |\n| ---: | :--- |\n| 2 | 二 |\n| 1 | 一 |\n\n后文",
    );
    expect(createTableReorder(state, from, to, "row", 0, 1)).toBeNull();
    expect(createTableReorder(state, from, to, "column", 0, 3)).toBeNull();
  });

  it("pastes a rectangular range with CRLF, bounds and a single undo", () => {
    const source =
      "前文\r\n\r\n| A | B |\r\n| --- | ---: |\r\n| keep | old |\r\n\r\n后文";
    let state = createSourceEditorState({
      text: source,
      lineSeparator: "\r\n",
    });
    const from = state.doc.line(3).from;
    const to = state.doc.line(5).to;
    const spec = createTableRangePaste(state, from, to, 1, 1, [
      ["中文", "第二列"],
      ["值", "🙂"],
    ]);
    expect(spec).not.toBeNull();
    state = state.update(spec!).state;
    expect(state.sliceDoc()).toBe(
      "前文\r\n\r\n| A | B |  |\r\n| --- | ---: | --- |\r\n| keep | 中文 | 第二列 |\r\n|  | 值 | 🙂 |\r\n\r\n后文",
    );
    expect(undoDepth(state)).toBe(1);
    undo({
      state,
      dispatch: (transaction) => {
        state = transaction.state;
      },
    });
    expect(state.sliceDoc()).toBe(source);
    const readOnly = createSourceEditorState({
      text: source,
      lineSeparator: "\r\n",
      readOnly: true,
    });
    expect(createTableCellEdit(readOnly, from, to, 1, 1, "拒绝")).toBeNull();
    expect(
      createTableRangePaste(readOnly, from, to, 1, 1, [["拒绝"]]),
    ).toBeNull();
    expect(
      createTableRangePaste(state, from, to, 1, 199, [["1", "2"]]),
    ).toBeNull();
  });

  it("pastes only targeted table text and uses the logical head of a retained rectangle", () => {
    const authored =
      "| A | B | C |\r\n|  :----- | ------: | :-------: |\r\n| a\\|b  | old   | third |\r\n| short  |\r\n\r\nAfter";
    const state = createSourceEditorState({
      text: authored,
      lineSeparator: "\r\n",
    });
    const spec = createTableRangePaste(
      state,
      0,
      state.doc.line(4).to,
      1,
      1,
      [["更新"]],
      { row: 2, column: 2 },
    )!;
    const updated = state.update(spec);
    expect(updated.state.sliceDoc()).toBe(authored.replace("old", "更新"));
    expect(updated.newSelection.main.head).toBe(updated.state.doc.line(4).to);
    expect(
      state.update(
        createTableRangePaste(state, 0, state.doc.line(4).to, 1, 1, [["old"]])!,
      ).docChanged,
    ).toBe(false);
  });
  it("grows the grid without rewriting short rows or exposing overflow cells", () => {
    const authored =
      "|  A | B  |\n|  :----- | ------:  |\n| target | old |\n| short  |\n|  keep | value | overflow |\n\nAfter";
    const state = createSourceEditorState({ text: authored });
    const changed = state.update(
      createTableRangePaste(
        state,
        0,
        state.doc.line(5).to,
        1,
        1,
        [["new", "extra"], [], [], ["tail", "end"]],
        { row: 4, column: 2 },
      )!,
    ).state;
    expect(changed.sliceDoc()).toBe(
      "|  A | B  |  |\n|  :----- | ------:  | --- |\n| target | new | extra |\n| short  |\n|  keep | value |  | overflow |\n|  | tail | end |\n\nAfter",
    );
    expect(
      changed.doc.sliceString(
        changed.selection.main.head,
        changed.selection.main.head + 3,
      ),
    ).toBe("end");
  });
  it("keeps pasted quote markers, empty edge cells and backslashes inside the table", () => {
    const authored = "A | B\n--- | ---\nfirst | second\n|a|b|\n\nAfter";
    const state = createSourceEditorState({ text: authored });
    const changed = state.update(
      createTableRangePaste(state, 0, state.doc.line(4).to, 1, 0, [
        ["> literal", ""],
        ["path\\", "next"],
      ])!,
    ).state;
    const model = tableCellRange(changed, 0, changed.doc.line(4).to, 1, 0);
    expect(model?.text).toBe("> literal");
    expect(changed.sliceDoc()).toBe(
      "A | B\n--- | ---\n|> literal | |\n|path\\ |next|\n\nAfter",
    );
  });

  it("edits only the selected cell and preserves CRLF, spacing, neighbors and undo", () => {
    const source =
      "前言\r\n\r\n  | A | B |\r\n  | --- | --- |\r\n  | 中文 |  二   |\r\n\r\n尾段";
    let state = createSourceEditorState({
      text: source,
      lineSeparator: "\r\n",
    });
    const from = state.doc.line(3).from + 2;
    const to = state.doc.line(5).to;
    const cell = tableCellRange(state, from, to, 1, 1)!;
    expect(cell.text).toBe("二");
    const spec = createTableCellEdit(state, from, to, 1, 1, "三|四\n五")!;
    state = state.update(spec).state;
    expect(state.sliceDoc()).toBe(source.replace("二", "三\\|四<br>五"));
    expect(
      undo({
        state,
        dispatch: (transaction) => {
          state = transaction.state;
        },
      }),
    ).toBe(true);
    expect(state.sliceDoc()).toBe(source);
  });

  it("parses escaped pipes, code spans, Unicode and alignment", () => {
    const source = [
      "| 名称\\|别名 | `a|b` | 🙂 |",
      "| :--- | :---: | ---: |",
      "| 一 | 二 | 三 |",
    ].join("\n");
    const table = parseGfmTable(source);

    expect(table).toEqual({
      header: ["名称\\|别名", "`a|b`", "🙂"],
      alignments: ["left", "center", "right"],
      rows: [["一", "二", "三"]],
    });
    expect(serializeGfmTable(table!)).toBe(source);
  });

  it("normalizes short body rows without losing source cell content", () => {
    expect(parseGfmTable("A | B | C\n--- | --- | ---\n值 |")?.rows).toEqual([
      ["值", "", ""],
    ]);
    expect(parseGfmTable("| A |\n| nope |")).toBeNull();
  });
});

describe("column alignment preserves authored source", () => {
  it("maps other carets instead of dropping them", () => {
    const source = "前文\n\n| 名称 |\n| ----- |\n| 中文 |\n\n后文";
    let state = createSourceEditorState({ text: source });
    state = state.update({
      effects: StateEffect.appendConfig.of(
        EditorState.allowMultipleSelections.of(true),
      ),
    }).state;
    const positions = [
      1,
      source.indexOf("中文") + 1,
      source.indexOf("后文") + 1,
    ];
    state = state.update({
      selection: EditorSelection.create(
        positions.map((at) => EditorSelection.cursor(at)),
        1,
      ),
    }).state;
    const result = state.update(
      createTableEditTransaction(state, "alignCenter")!,
    ).state;
    expect(result.doc.toString()).toBe(source.replace("-----", ":-----:"));
    expect(result.selection.ranges.map((range) => range.head)).toEqual([
      positions[0],
      positions[1]! + 2,
      positions[2]! + 2,
    ]);
    expect(result.selection.mainIndex).toBe(1);
  });
  for (const prefix of ["", "> ", "- ", "> - "]) {
    const continuation = prefix.replace("- ", "  ");
    const source =
      "前文\n\n" +
      [
        "| 名称  | 数量 | 说明 |",
        "| :-----\t| ---: | --- |",
        "| 中文🙂  | `a\\|b` | [链](https://example.com)  |",
        "| 尾行 |",
      ]
        .map((row, index) => (index === 0 ? prefix : continuation) + row)
        .join("\n") +
      "\n\n后文";
    for (const [command, marker] of [
      ["alignDefault", "-----"],
      ["alignLeft", ":-----"],
      ["alignCenter", ":-----:"],
      ["alignRight", "-----:"],
    ] as const) {
      it(`changes only delimiter colons for ${prefix || "root"} ${command} and retains caret/history`, () => {
        let state = createSourceEditorState({
          text: source.replaceAll("\n", "\r\n"),
          lineSeparator: "\r\n",
          mode: "source",
        });
        state = state.update({
          selection: { anchor: source.indexOf("中文🙂") + 2 },
        }).state;
        const before = state;
        const spec = createTableEditTransaction(state, command);
        expect(spec).not.toBeNull();
        const transaction = state.update(spec!);
        const expected = source.replace(":-----", marker);
        expect(transaction.newDoc.toString()).toBe(expected);
        expect(transaction.newSelection.main.head).toBe(
          expected.indexOf("中文🙂") + 2,
        );
        expect(transaction.state.lineBreak).toBe("\r\n");
        const changed: number[] = [];
        transaction.changes.iterChangedRanges((from, to) =>
          changed.push(to - from),
        );
        expect(changed).toEqual(command === "alignLeft" ? [] : [6]);
        state = transaction.state;
        expect(undoDepth(state)).toBe(command === "alignLeft" ? 0 : 1);
        if (command === "alignLeft") return;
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
        expect(state.selection.main.head).toBe(expected.indexOf("中文🙂") + 2);
      });
    }
  }
  it("keeps existing dash count and outer-pipe style in header-only tables", () => {
    const source = "名称 | 数量\n------ | :-------:\n\n尾段";
    let state = createSourceEditorState({ text: source, mode: "source" });
    state = state.update({ selection: { anchor: 1 } }).state;
    const result = state.update(
      createTableEditTransaction(state, "alignRight")!,
    ).state;
    expect(result.doc.toString()).toBe(
      "名称 | 数量\n------: | :-------:\n\n尾段",
    );
    expect(result.selection.main.head).toBe(1);
  });
  it("does not rewrite an already selected alignment or add undo history", () => {
    const source = "| 名称 |\n| :-------: |\n| 中文 |";
    let state = createSourceEditorState({ text: source });
    state = state.update({
      selection: { anchor: source.indexOf("中文") + 1 },
    }).state;
    const transaction = state.update(
      createTableEditTransaction(state, "alignCenter")!,
    );
    expect(transaction.docChanged).toBe(false);
    expect(transaction.newSelection.eq(state.selection)).toBe(true);
    expect(undoDepth(transaction.state)).toBe(0);
  });
});

describe("table structure transactions", () => {
  const source = [
    "| A | B |",
    "| --- | :---: |",
    "| a1 | b1 |",
    "| a2 | b2 |",
  ].join("\n");

  it("adds, deletes and moves rows as one source replacement", () => {
    const inserted = edit(source, "addRowBefore", "a2");
    expect(inserted.doc.toString()).toBe(
      [
        "| A | B |",
        "| --- | :---: |",
        "| a1 | b1 |",
        "|  |  |",
        "| a2 | b2 |",
      ].join("\n"),
    );
    expect(undoDepth(inserted)).toBe(1);

    let undone = inserted;
    expect(
      undo({
        state: undone,
        dispatch: (transaction) => {
          undone = transaction.state;
        },
      }),
    ).toBe(true);
    expect(undone.doc.toString()).toBe(source);

    expect(edit(source, "deleteRow", "a1").doc.toString()).not.toContain("a1");
    expect(edit(source, "moveRowUp", "a2").doc.toString()).toContain(
      "| a2 | b2 |\n| a1 | b1 |",
    );
    expect(edit(source, "moveRowDown", "a1").doc.toString()).toContain(
      "| a2 | b2 |\n| a1 | b1 |",
    );
  });

  it("adds, deletes, moves and aligns columns while preserving CRLF", () => {
    const crlf = source.replaceAll("\n", "\r\n");
    const inserted = edit(crlf, "addColumnBefore", "b1", "\r\n");
    expect(inserted.doc.toString()).toBe(
      [
        "| A |  | B |",
        "| --- | --- | :---: |",
        "| a1 |  | b1 |",
        "| a2 |  | b2 |",
      ].join("\n"),
    );
    expect(inserted.lineBreak).toBe("\r\n");

    expect(edit(source, "deleteColumn", "b1").doc.toString()).toBe(
      "| A |\n| --- |\n| a1 |\n| a2 |",
    );
    expect(edit(source, "moveColumnLeft", "b1").doc.toString()).toBe(
      "| B | A |\n| :---: | --- |\n| b1 | a1 |\n| b2 | a2 |",
    );
    expect(edit(source, "alignRight", "a1").doc.toString()).toContain(
      "| ---: | :---: |",
    );
    expect(edit(source, "alignDefault", "b1").doc.toString()).toContain(
      "| --- | --- |",
    );
  });

  it("rejects destructive boundary operations", () => {
    let state = createSourceEditorState({
      text: "| A |\n| --- |\n| only |",
      mode: "source",
    });
    state = state.update({ selection: { anchor: state.doc.length - 2 } }).state;

    expect(createTableEditTransaction(state, "deleteColumn")).toBeNull();
    expect(createTableEditTransaction(state, "moveColumnLeft")).toBeNull();
    expect(createTableEditTransaction(state, "moveRowUp")).toBeNull();
    expect(createTableEditTransaction(state, "moveRowDown")).toBeNull();
  });
});
