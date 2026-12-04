import { undo, undoDepth } from "@codemirror/commands";
import { ensureSyntaxTree } from "@codemirror/language";
import { EditorSelection, Text, type EditorState } from "@codemirror/state";
import { marked, type Token, type Tokens } from "marked";
import { describe, expect, it } from "vitest";
import { createSourceEditorState } from "./source-editor.js";
import {
  createSelectionEditTransaction,
  createAdjacentParagraphTransaction,
  createBlockBoundaryNavigation,
} from "./block-editing.js";
import { createSelectionInputTransaction } from "./selection-input.js";
import {
  createTableCellEdit,
  createTableEditTransaction,
  createTableRangePaste,
  tableCellRange,
} from "./table.js";

const containers = [
  ["> ", "> ", ["quote"]],
  ["> > ", "> > ", ["quote", "quote"]],
  ["- ", "  ", ["list"]],
  ["- > ", "  > ", ["list", "quote"]],
  ["> 3. ", ">    ", ["quote", "list"]],
  ["- - ", "    ", ["list", "list"]],
  ["> - [x] ", ">   ", ["quote", "list"]],
] as const;
const rows = ["| H | N |", "| --- | ---: |", "| A | 1 |", "| B | 2 |"];
function fixture(prefix: string, continuation: string) {
  return (
    prefix +
    "before\n" +
    continuation.trimEnd() +
    "\n" +
    rows.map((row) => continuation + row).join("\n") +
    "\n" +
    continuation.trimEnd() +
    "\n" +
    continuation +
    "after\n\nEnd"
  );
}
function tableRange(state: EditorState) {
  let result: { from: number; to: number } | undefined;
  ensureSyntaxTree(state, state.doc.length, 100)!.iterate({
    enter(node) {
      if (node.name === "Table") result = { from: node.from, to: node.to };
    },
  });
  expect(result).toBeDefined();
  return result!;
}
function tablePaths(tokens: Token[], path: string[] = []): string[][] {
  return tokens.flatMap((token) => {
    if (token.type === "table") return [path];
    if (token.type === "blockquote")
      return tablePaths((token as Tokens.Blockquote).tokens, [
        ...path,
        "quote",
      ]);
    if (token.type === "list")
      return (token as Tokens.List).items.flatMap((item) =>
        tablePaths(item.tokens, [...path, "list"]),
      );
    return [];
  });
}
function undone(state: EditorState, source: string) {
  expect(undoDepth(state)).toBe(1);
  expect(
    undo({ state, dispatch: (transaction) => (state = transaction.state) }),
  ).toBe(true);
  expect(state.doc.toString()).toBe(source);
}

describe("parsed nested GFM table transport", () => {
  for (const [prefix, continuation, path] of containers) {
    for (const direction of [-1, 1] as const)
      it(`navigates and inserts prose next to the table in ${prefix}, direction=${direction}`, () => {
        const source = fixture(prefix, continuation);
        const initial = createSourceEditorState({
          text: source,
          mode: "hybrid",
        });
        const { from, to } = tableRange(initial);
        const navigation = createBlockBoundaryNavigation(
          initial,
          from,
          to,
          direction,
        );
        expect(navigation).not.toBeNull();
        const moved = initial.update(navigation!).state;
        expect(moved.doc.toString()).toBe(source);
        expect(moved.selection.main.head).toBe(
          direction < 0
            ? source.indexOf("before") + "before".length
            : source.indexOf("after"),
        );
        const spec = createAdjacentParagraphTransaction(
          initial,
          from,
          to,
          direction,
        );
        expect(spec).not.toBeNull();
        const next = initial.update(spec!).state;
        const at = direction < 0 ? from : to;
        const added = "\n" + continuation.trimEnd() + "\n" + continuation;
        expect(next.doc.toString()).toBe(
          source.slice(0, at) + added + source.slice(at),
        );
        expect(next.selection.main.head).toBe(
          direction < 0 ? at : at + added.length,
        );
        const written = next.update(next.replaceSelection("新段🙂")).state;
        expect(tablePaths(marked.lexer(written.doc.toString()))).toEqual([
          path,
        ]);
        undone(next, source);
      });
    for (const reverse of [false, true])
      it(`edits a linear range across true cells in ${prefix}, reverse=${reverse}`, () => {
        const source = fixture(prefix, continuation).replace(
          "| A | 1 |",
          "| **ABCD** | *EFGH* |",
        );
        const initial = createSourceEditorState({
          text: source,
          mode: "hybrid",
        }).update({
          selection: EditorSelection.range(
            source.indexOf(reverse ? "GH" : "CD"),
            source.indexOf(reverse ? "CD" : "GH"),
          ),
          filter: false,
        }).state;
        for (const input of [false, true]) {
          const spec = input
            ? createSelectionInputTransaction(
                initial,
                [Text.of(["X|Z", "Y"])],
                "type",
              )
            : createSelectionEditTransaction(initial, "delete");
          expect(spec).not.toBeNull();
          const next = initial.update(spec!).state;
          const expected = source.replace(
            "| **ABCD** | *EFGH* |",
            input ? "| **ABX\\|Z<br>Y** | *GH* |" : "| **AB** | *GH* |",
          );
          expect(next.doc.toString()).toBe(expected);
          expect(tablePaths(marked.lexer(expected))).toEqual([path]);
          undone(next, source);
        }
      });
    it(`edits and locates true cells in ${prefix} without importing container marks`, () => {
      const source = fixture(prefix, continuation);
      let state = createSourceEditorState({ text: source, mode: "hybrid" });
      const { from, to } = tableRange(state);
      expect(tablePaths(marked.lexer(source))).toEqual([path]);
      expect(tableCellRange(state, from, to, 0, 0)?.text).toBe("H");
      const cell = tableCellRange(state, from, to, 2, 0)!;
      expect(cell.text).toBe("B");
      expect(state.doc.sliceString(cell.from, cell.to)).toBe("B");
      const spec = createTableCellEdit(state, from, to, 2, 0, "中文|🙂\n行");
      expect(spec).not.toBeNull();
      state = state.update(spec!).state;
      expect(state.doc.toString()).toBe(
        source.replace("| B | 2 |", "| 中文\\|🙂<br>行 | 2 |"),
      );
      expect(state.selection.main.head).toBe(
        state.doc.toString().indexOf("中文") + "中文\\|🙂<br>行".length,
      );
      expect(tablePaths(marked.lexer(state.doc.toString()))).toEqual([path]);
      undone(state, source);
    });

    it(`changes columns inside ${prefix} and keeps adjacent prose and the target caret`, () => {
      const source = fixture(prefix, continuation);
      let state = createSourceEditorState({ text: source, mode: "hybrid" });
      state = state.update({
        selection: { anchor: source.indexOf("2 |") },
        filter: false,
      }).state;
      const spec = createTableEditTransaction(state, "addColumnBefore");
      expect(spec).not.toBeNull();
      state = state.update(spec!).state;
      const expected = source
        .replace("| H | N |", "| H |  | N |")
        .replace("| --- | ---: |", "| --- | --- | ---: |")
        .replace("| A | 1 |", "| A |  | 1 |")
        .replace("| B | 2 |", "| B |  | 2 |");
      expect(state.doc.toString()).toBe(expected);
      const { from, to } = tableRange(state);
      expect(state.selection.main.head).toBe(
        tableCellRange(state, from, to, 2, 1)!.from,
      );
      expect(tablePaths(marked.lexer(expected))).toEqual([path]);
      undone(state, source);
    });

    it(`pastes a rectangle inside ${prefix} and grows columns without detaching the table`, () => {
      const source = fixture(prefix, continuation);
      let state = createSourceEditorState({ text: source, mode: "hybrid" });
      const { from, to } = tableRange(state);
      const spec = createTableRangePaste(state, from, to, 1, 1, [
        ["甲", "乙"],
        ["丙", "丁"],
      ]);
      expect(spec).not.toBeNull();
      state = state.update(spec!).state;
      const expected = source
        .replace("| H | N |", "| H | N |  |")
        .replace("| --- | ---: |", "| --- | ---: | --- |")
        .replace("| A | 1 |", "| A | 甲 | 乙 |")
        .replace("| B | 2 |", "| B | 丙 | 丁 |");
      expect(state.doc.toString()).toBe(expected);
      expect(state.selection.main.head).toBe(expected.indexOf("甲"));
      expect(tablePaths(marked.lexer(expected))).toEqual([path]);
      undone(state, source);
    });
  }
});
