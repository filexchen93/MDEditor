import { EditorSelection } from "@codemirror/state";
import { ensureSyntaxTree } from "@codemirror/language";
import { describe, expect, it } from "vitest";
import { createSourceEditorState } from "./source-editor.js";
import {
  createTableEditTransaction,
  getTableEditAvailability,
  type TableEditCommand,
} from "./table.js";
import { getMarkdownFormattingContext } from "./formatting-context.js";

const commands: readonly TableEditCommand[] = [
  "addRowBefore",
  "addRowAfter",
  "deleteRow",
  "moveRowUp",
  "moveRowDown",
  "addColumnBefore",
  "addColumnAfter",
  "deleteColumn",
  "moveColumnLeft",
  "moveColumnRight",
  "sortColumnAscending",
  "sortColumnDescending",
  "formatTableSource",
  "alignDefault",
  "alignLeft",
  "alignCenter",
  "alignRight",
];
const rows = [
  "| A | B |",
  "| --- | --- |",
  "| one | two |",
  "| three | four |",
];

describe("table command availability", () => {
  for (const prefix of ["", "> ", "- ", "> - "]) {
    const continuation = prefix.replace("- ", "  ");
    const source =
      "Before\n\n" +
      rows.map((row, i) => (i === 0 ? prefix : continuation) + row).join("\n") +
      "\n\nAfter";
    for (const [needle, disabled] of [
      ["A", ["deleteRow", "moveRowUp", "moveRowDown", "moveColumnLeft"]],
      ["one", ["moveRowUp", "moveColumnLeft"]],
      ["four", ["moveRowDown", "moveColumnRight"]],
    ] as const) {
      it(`reports exact row and column boundaries at ${prefix}${needle}`, () => {
        let state = createSourceEditorState({ text: source });
        state = state.update({
          selection: { anchor: source.indexOf(needle) + 1 },
        }).state;
        const available = getTableEditAvailability(state);
        for (const command of commands) {
          expect(available[command], command).toBe(
            !(disabled as readonly TableEditCommand[]).includes(command),
          );
          expect(
            createTableEditTransaction(state, command) !== null,
            command,
          ).toBe(available[command]);
        }
        expect(getMarkdownFormattingContext(state).table).toEqual(available);
        expect(state.doc.toString()).toBe(source);
      });
    }
  }
  it("does not offer deletion of the sole column", () => {
    let state = createSourceEditorState({ text: "| A |\n| --- |\n| body |" });
    state = state.update({
      selection: { anchor: state.doc.toString().indexOf("body") },
    }).state;
    expect(getTableEditAvailability(state)).toMatchObject({
      deleteColumn: false,
      moveColumnLeft: false,
      moveColumnRight: false,
      addColumnAfter: true,
      deleteRow: true,
    });
  });
  it.each(["outside", "one cell", "multiple cells", "read-only", "code"])(
    "reports the structure commands available for %s",
    (kind) => {
      const source =
        kind === "code"
          ? "```\n" + rows.join("\n") + "\n```"
          : "Before\n\n" + rows.join("\n");
      let state = createSourceEditorState({
        text: source,
        readOnly: kind === "read-only",
      });
      const at = source.indexOf("one");
      state = state.update({
        selection: EditorSelection.single(
          kind === "outside" ? 0 : at,
          kind === "one cell"
            ? at + 2
            : kind === "multiple cells"
              ? source.indexOf("two") + 1
              : kind === "outside"
                ? 0
                : at,
        ),
      }).state;
      const available =
        kind === "one cell"
          ? {
              sortColumnAscending: true,
              sortColumnDescending: true,
              formatTableSource: true,
              alignDefault: true,
              alignLeft: true,
              alignCenter: true,
              alignRight: true,
            }
          : {};
      expect(getTableEditAvailability(state)).toEqual(available);
      expect(getMarkdownFormattingContext(state).table).toEqual(available);
      for (const command of commands)
        expect(createTableEditTransaction(state, command) !== null).toBe(
          Object.hasOwn(available, command),
        );
    },
  );
  it("does not treat selected delimiter syntax as a cell text selection", () => {
    const source = rows.join("\n");
    const initial = createSourceEditorState({ text: source });
    expect(ensureSyntaxTree(initial, source.length, 1000)).not.toBeNull();
    const start = source.indexOf("---");
    const state = initial.update({
      selection: EditorSelection.single(start, start + 3),
    }).state;
    expect(getTableEditAvailability(state)).toEqual({});
    expect(getMarkdownFormattingContext(state).tableAlignment).toBeUndefined();
    expect(createTableEditTransaction(state, "alignCenter")).toBeNull();
  });
  it("aligns a nested source cell whose selected text contains an escaped pipe", () => {
    const selected = "甲\\|乙";
    const source = `> - | 名称 | 数量 |\n>   | :---- | ---: |\n>   | ${selected} | 8 |`;
    const initial = createSourceEditorState({ text: source });
    expect(ensureSyntaxTree(initial, source.length, 1000)).not.toBeNull();
    const start = source.indexOf(selected);
    const state = initial.update({
      selection: EditorSelection.single(start, start + selected.length),
    }).state;
    expect(
      getMarkdownFormattingContext(state).tableAlignment?.pressed.left,
    ).toBe(true);
    const transaction = createTableEditTransaction(state, "alignCenter");
    expect(transaction).not.toBeNull();
    const result = state.update(transaction!).state;
    expect(result.doc.toString()).toBe(source.replace(":----", ":----:"));
    expect(
      result.sliceDoc(result.selection.main.from, result.selection.main.to),
    ).toBe(selected);
    expect(result.selection.main.anchor).toBeLessThan(
      result.selection.main.head,
    );
  });
  it("keeps capability feedback empty for a selection beyond the formatting line budget", () => {
    let state = createSourceEditorState({
      text: Array(600).fill("line").join("\n"),
    });
    state = state.update({
      selection: EditorSelection.single(0, state.doc.length),
    }).state;
    expect(getMarkdownFormattingContext(state)).toMatchObject({
      heading: "mixed",
      table: {},
    });
  });
});
