import { redo, undo } from "@codemirror/commands";
import {
  EditorSelection,
  EditorState,
  StateEffect,
  Text,
  type Transaction,
  type TransactionSpec,
} from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { dispatchEditorTransactions } from "./selection-history.js";
import { expect, it } from "vitest";
import { createSourceEditorState } from "./source-editor.js";
import {
  createSelectionEditTransaction,
  createSelectionEditWithPositions,
} from "./block-editing.js";
import { createSelectionInputTransaction } from "./selection-input.js";
import { collectProgressiveDecorations } from "./progressive-rendering.js";
import { isLiteralBlockCaret } from "./structural-selection.js";
import { literalBlockAt } from "./literal-block.js";
import { createMarkdownProfile } from "@mdeditor/markdown";

const layouts = [
  ["", ""],
  ["> ", "> "],
  ["- ", "  "],
  ["> 7. ", ">    "],
  ["> - [x] ", ">   "],
  [">\t- ", ">      "],
] as const;
function continued(state: EditorState, value: string) {
  const spec = createSelectionInputTransaction(
    state,
    [Text.of([value])],
    "type",
  );
  return apply(
    state,
    spec ?? {
      ...state.replaceSelection(Text.of([value])),
      userEvent: "input.type",
    },
  );
}
function apply(state: EditorState, spec: TransactionSpec) {
  let current = state;
  const view = {
    get state() {
      return current;
    },
    update(transactions: readonly Transaction[]) {
      current = transactions.at(-1)!.state;
    },
    dispatch(next: TransactionSpec) {
      dispatchEditorTransactions([current.update(next)], view);
    },
  } as unknown as EditorView;
  dispatchEditorTransactions([state.update(spec)], view);
  return current;
}
for (const [prefix, continuation] of layouts) {
  for (const edge of ["start", "end", "clear"] as const)
    it(`single-line math ${prefix} keeps a writable ${edge} body with whitespace`, () => {
      const text = `${prefix}$$  ABCD \t$$\n\nEnd`;
      const start = text.indexOf("$$") + 2;
      const end = text.lastIndexOf("$$");
      const state = createSourceEditorState({ text, mode: "hybrid" }).update({
        selection:
          edge === "clear"
            ? EditorSelection.range(end, start)
            : EditorSelection.cursor(edge === "start" ? start : end),
      }).state;
      const spec = createSelectionEditTransaction(
        state,
        edge === "clear" ? "delete" : "line",
      );
      expect(spec).not.toBeNull();
      let next = apply(state, spec!);
      const body =
        edge === "clear"
          ? ""
          : edge === "start"
            ? "\n  ABCD \t"
            : "  ABCD \t\n";
      const expected = `${prefix}$$\n${body
        .split("\n")
        .map((line) => continuation + line)
        .join("\n")}\n${continuation}$$\n\nEnd`;
      expect(next.doc.toString()).toBe(expected);
      expect(isLiteralBlockCaret(next, next.selection.main.head)).toBe(true);
      const at = next.selection.main.head;
      expect(continued(next, "Q*").doc.toString()).toBe(
        expected.slice(0, at) + "Q*" + expected.slice(at),
      );
      expect(
        undo({
          state: next,
          dispatch: (tx) => {
            next = tx.state;
          },
        }),
      ).toBe(true);
      expect(next.doc.toString()).toBe(text);
      expect(next.selection.eq(state.selection)).toBe(true);
    });
}

for (const kind of ["line", "type", "paste"] as const)
  it(`single-line math mixed ${kind} keeps parked body carets, prose styles and main index`, () => {
    const text = "$$ABCD$$\n\nBefore **EFGH** after\n\n$$IJKL$$";
    const a = text.indexOf("BC"),
      b = text.indexOf("FG"),
      c = text.indexOf("KL");
    const state = createSourceEditorState({ text, mode: "hybrid" }).update({
      effects: StateEffect.appendConfig.of(
        EditorState.allowMultipleSelections.of(true),
      ),
      selection: EditorSelection.create(
        [
          EditorSelection.range(a, a + 2),
          EditorSelection.range(b, b + 2),
          EditorSelection.cursor(c),
        ],
        1,
      ),
    }).state;
    const spec =
      kind === "line"
        ? createSelectionEditTransaction(state, "line")
        : createSelectionInputTransaction(
            state,
            [Text.of(["X", "Y"]), Text.of(["U"]), Text.of(["M", "N"])],
            kind,
          );
    expect(spec).not.toBeNull();
    let next = apply(state, spec!);
    expect(next.selection.mainIndex).toBe(1);
    expect(next.selection.ranges).toHaveLength(3);
    expect(next.doc.toString()).toContain(
      kind === "line" ? "$$\nA\nD\n$$" : "$$\nAX\nYD\n$$",
    );
    expect(next.doc.toString()).toContain(
      kind === "line" ? "$$\nIJ\nKL\n$$" : "$$\nIJM\nNKL\n$$",
    );
    expect(isLiteralBlockCaret(next, next.selection.ranges[0]!.head)).toBe(
      true,
    );
    expect(isLiteralBlockCaret(next, next.selection.ranges[2]!.head)).toBe(
      true,
    );
    const edited = next.doc.toString();
    expect(
      undo({
        state: next,
        dispatch: (tx) => {
          next = tx.state;
        },
      }),
    ).toBe(true);
    expect(next.doc.toString()).toBe(text);
    expect(next.selection.eq(state.selection)).toBe(true);
    expect(
      redo({
        state: next,
        dispatch: (tx) => {
          next = tx.state;
        },
      }),
    ).toBe(true);
    expect(next.doc.toString()).toBe(edited);
  });

it("Source mode keeps raw formula input and character positions", () => {
  const text = "> - [x] $$ABCD$$";
  const from = text.indexOf("BC");
  const state = createSourceEditorState({ text, mode: "source" }).update({
    selection: EditorSelection.range(from, from + 2),
  }).state;
  const next = apply(state, {
    ...state.replaceSelection(Text.of(["X", "# Y"])),
    userEvent: "input.type",
  });
  expect(next.doc.toString()).toBe(text.replace("BC", "X\n# Y"));
});
it("promoted formula maps parked body edges while retaining other parked positions", () => {
  const text = "$$ABCD$$\n\nEnd";
  const state = createSourceEditorState({ text, mode: "hybrid" }).update({
    selection: EditorSelection.range(3, 5),
  }).state;
  const spec = createSelectionEditWithPositions(state, "line", false, [
    2,
    6,
    text.length,
  ]);
  expect(spec).not.toBeNull();
  const next = apply(state, spec!.transaction);
  const expected = "$$\nA\nD\n$$\n\nEnd";
  expect(next.doc.toString()).toBe(expected);
  expect(spec!.parked).toEqual([3, 6, expected.length]);
});
it("read-only formulas reject newlines and replacement", () => {
  const text = "$$ABCD$$";
  const state = createSourceEditorState({
    text,
    mode: "hybrid",
    readOnly: true,
  }).update({ selection: EditorSelection.range(3, 5) }).state;
  expect(createSelectionEditTransaction(state, "line")).toBeNull();
  expect(
    createSelectionInputTransaction(state, [Text.of(["X", "Y"])], "type"),
  ).toBeNull();
  expect(state.doc.toString()).toBe(text);
});
for (const text of [
  "\\$$ABCD$$",
  "`$$ABCD$$`",
  "```md\n$$ABCD$$\n```",
  "$$ABCD$$",
])
  it(`does not promote escaped, code or disabled formula syntax: ${text}`, () => {
    const state = createSourceEditorState({
      text,
      mode: "hybrid",
      markdownProfile:
        text === "$$ABCD$$"
          ? createMarkdownProfile({ blockMath: false })
          : undefined,
    }).update({
      selection: EditorSelection.range(
        text.indexOf("BC"),
        text.indexOf("BC") + 2,
      ),
    }).state;
    expect(
      literalBlockAt(state, state.selection.main.from)?.singleLineMath,
    ).not.toBe(true);
    const spec = createSelectionInputTransaction(
      state,
      [Text.of(["X", "Y"])],
      "type",
    );
    expect(spec).not.toBeNull();
    const next = apply(state, spec!);
    expect(next.doc.toString()).not.toMatch(/^\$\$$/mu);
    if (text.startsWith("```md"))
      expect(next.doc.toString()).toBe(text.replace("BC", "X\nY"));
  });

for (const [prefix, continuation] of layouts)
  for (const kind of ["line", "paragraph", "type", "paste"] as const)
    for (const direction of ["caret", "forward", "reverse"] as const)
      it(`single-line math ${prefix} ${kind}, ${direction}, converts with literal body and history`, () => {
        const text = `${prefix}$$ABCD$$\n\nEnd`;
        const a = text.indexOf(direction === "caret" ? "CD" : "BC");
        const b = direction === "caret" ? a : a + 2;
        const state = createSourceEditorState({ text, mode: "hybrid" }).update({
          selection: EditorSelection.range(
            direction === "reverse" ? b : a,
            direction === "reverse" ? a : b,
          ),
        }).state;
        const value =
          kind === "type" || kind === "paste" ? "X\n\n# Y\n- Z\n    T" : "\n";
        const spec =
          kind === "type" || kind === "paste"
            ? createSelectionInputTransaction(
                state,
                [Text.of(value.split("\n"))],
                kind,
              )
            : createSelectionEditTransaction(state, kind);
        expect(spec).not.toBeNull();
        let next = apply(state, spec!);
        const body = direction === "caret" ? `AB${value}CD` : `A${value}D`;
        const expected = `${prefix}$$\n${body
          .split("\n")
          .map((line) => continuation + line)
          .join("\n")}\n${continuation}$$\n\nEnd`;
        expect(next.doc.toString()).toBe(expected);
        const preview = collectProgressiveDecorations(next).filter(
          (item) => item.kind === "complex-block",
        );
        expect(preview).toHaveLength(1);
        expect(preview[0]!.complex?.source).toBe(body);
        expect(isLiteralBlockCaret(next, next.selection.main.head)).toBe(true);
        const beforeTyping = next;
        next = continued(next, "中文🙂*");
        const inserted = expected.indexOf(direction === "caret" ? "CD" : "D\n");
        expect(next.doc.toString()).toBe(
          expected.slice(0, inserted) + "中文🙂*" + expected.slice(inserted),
        );
        expect(
          undo({
            state: next,
            dispatch: (tx) => {
              next = tx.state;
            },
          }),
        ).toBe(true);
        expect(next.doc.toString()).toBe(expected);
        expect(next.selection.eq(beforeTyping.selection)).toBe(true);
        expect(
          undo({
            state: next,
            dispatch: (tx) => {
              next = tx.state;
            },
          }),
        ).toBe(true);
        expect(next.doc.toString()).toBe(text);
        expect(next.selection.eq(state.selection)).toBe(true);
        expect(
          redo({
            state: next,
            dispatch: (tx) => {
              next = tx.state;
            },
          }),
        ).toBe(true);
        expect(next.doc.toString()).toBe(expected);
        expect(continued(next, "Q").doc.toString()).toBe(
          expected.slice(0, inserted) + "Q" + expected.slice(inserted),
        );
      });
