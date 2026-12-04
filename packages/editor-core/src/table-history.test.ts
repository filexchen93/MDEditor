import { redo, undo, undoDepth } from "@codemirror/commands";
import {
  Compartment,
  EditorSelection,
  StateEffect,
  Transaction,
  type TransactionSpec,
} from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { describe, expect, it, vi } from "vitest";
import { createSourceEditorState } from "./source-editor.js";
import { dispatchEditorTransactions } from "./selection-history.js";
import {
  editPreviewCell,
  editPreviewTable,
  previewCellState,
  runTableHistoryShortcut,
} from "./table-preview.js";
import { createEditorModeExtension } from "./progressive-rendering.js";
import { tableCellRange, type TableEditCommand } from "./table.js";
import { findTablePosition } from "./table.js";
import { typingStyleComposition } from "./typing-style.js";
import { getMarkdownFormattingContext } from "./formatting-context.js";

const short = "| A | B | C |\n| --- | --- | --- |\n| short |";
function fixture(text = short, row = 1, column = 2, readOnly = false) {
  const rendering = new Compartment();
  let state = createSourceEditorState({ text, mode: "source", readOnly });
  state = state.update({
    effects: StateEffect.appendConfig.of(
      rendering.of(createEditorModeExtension("hybrid")),
    ),
  }).state;
  const start = text.indexOf("| A |");
  const end = findTablePosition(
    state.update({ selection: EditorSelection.cursor(start + 1) }).state,
  )!.to;
  const owner = { from: start, to: end, row, column };
  const cell = tableCellRange(state, start, end, row, column)!;
  state = state.update({
    selection: EditorSelection.cursor(cell.from),
    effects: editPreviewCell.of(owner),
  }).state;
  const view = {
    composing: false,
    focus() {},
    get state() {
      return state;
    },
    dom: { querySelector: () => null, querySelectorAll: () => [] },
    update(transactions: readonly Transaction[]) {
      for (const tr of transactions) state = tr.state;
    },
    dispatch(spec: TransactionSpec) {
      dispatchEditorTransactions(
        [state.update(spec)],
        view as unknown as EditorView,
      );
    },
  };
  const history = (direction: "undo" | "redo") =>
    (direction === "undo" ? undo : redo)({
      state,
      dispatch: (tr) =>
        dispatchEditorTransactions([tr], view as unknown as EditorView),
    });
  return { view: view as unknown as EditorView, history, rendering };
}
describe("logical preview cell history", () => {
  const key = (overrides: Partial<KeyboardEvent> = {}) => {
    const preventDefault = vi.fn();
    const event = {
      key: "z",
      ctrlKey: true,
      metaKey: false,
      altKey: false,
      shiftKey: false,
      isComposing: false,
      keyCode: 90,
      defaultPrevented: false,
      ...overrides,
      preventDefault,
    } as unknown as KeyboardEvent;
    return { event, preventDefault };
  };
  it("routes Ctrl/Meta undo and both redo variants from a restored rectangle", () => {
    const { view } = fixture();
    const owner = view.state.field(previewCellState)!;
    const first = tableCellRange(view.state, 0, short.length, 1, 0)!;
    view.dispatch({
      selection: EditorSelection.cursor(first.from),
      effects: editPreviewCell.of({
        ...owner,
        column: 0,
        anchorRow: 1,
        anchorColumn: 2,
        selecting: true,
      }),
    });
    expect(editPreviewTable(view, "deleteRow")).toBe(true);
    for (const { event, preventDefault } of [
      key(),
      key({ shiftKey: true }),
      key({ ctrlKey: false, metaKey: true }),
      key({ key: "y" }),
      key(),
    ]) {
      expect(runTableHistoryShortcut(view, event)).toBe(true);
      expect(preventDefault).toHaveBeenCalledExactlyOnceWith();
      if (event.shiftKey || event.key === "y")
        expect(view.state.doc.lines).toBe(2);
      else {
        expect(view.state.doc.toString()).toBe(short);
        expect(view.state.field(previewCellState)).toMatchObject({
          row: 1,
          column: 0,
          selecting: true,
          anchorColumn: 2,
        });
      }
    }
  });
  it.each([
    "composition",
    "boundary229",
    "alt",
    "noModifier",
    "other",
    "viewComposition",
    "stateComposition",
    "alreadyHandled",
  ])("preserves %s without consuming a table history key", (guard) => {
    const { view } = fixture();
    expect(editPreviewTable(view, "moveColumnLeft")).toBe(true);
    const text = view.state.doc.toString();
    if (guard === "viewComposition")
      Object.defineProperty(view, "composing", { value: true });
    if (guard === "stateComposition")
      view.dispatch({ effects: typingStyleComposition.of(true) });
    const { event, preventDefault } = key({
      isComposing: guard === "composition",
      keyCode: guard === "boundary229" ? 229 : 90,
      altKey: guard === "alt",
      ctrlKey: guard !== "noModifier",
      key: guard === "other" ? "x" : "z",
      defaultPrevented: guard === "alreadyHandled",
    });
    expect(runTableHistoryShortcut(view, event)).toBe(false);
    expect(preventDefault).not.toHaveBeenCalled();
    expect(view.state.doc.toString()).toBe(text);
    expect(view.state.field(previewCellState)?.column).toBe(1);
  });
  it.each(["> ", "- ", "> - ", "> > "])(
    "preserves ownership and container prefixes for %s",
    (prefix) => {
      const continuation = prefix.replace("- ", "  ");
      const text = short
        .split("\n")
        .map((line, index) => (index ? continuation : prefix) + line)
        .join("\n");
      const { view, history } = fixture(text);
      expect(editPreviewTable(view, "moveColumnLeft")).toBe(true);
      for (let i = 0; i < 3; i++) {
        expect(history("undo")).toBe(true);
        expect(view.state.doc.toString()).toBe(text);
        expect(view.state.field(previewCellState)).toMatchObject({
          from: prefix.length,
          row: 1,
          column: 2,
        });
        expect(history("redo")).toBe(true);
        expect(view.state.field(previewCellState)?.column).toBe(1);
      }
    },
  );
  it("maps a checkpoint when nonhistory text before the table is removed", () => {
    const { view, history } = fixture("Before\n\n" + short);
    expect(editPreviewTable(view, "deleteColumn")).toBe(true);
    view.dispatch({
      changes: { from: 0, to: 8 },
      annotations: Transaction.addToHistory.of(false),
    });
    expect(history("undo")).toBe(true);
    expect(view.state.doc.toString()).toBe(short);
    expect(view.state.field(previewCellState)).toMatchObject({
      from: 0,
      row: 1,
      column: 2,
    });
  });
  it("keeps an appended paragraph outside the restored table bounds", () => {
    const { view, history } = fixture();
    expect(editPreviewTable(view, "deleteColumn")).toBe(true);
    view.dispatch({
      changes: { from: view.state.doc.length, insert: "\n\nAfter" },
      annotations: Transaction.addToHistory.of(false),
    });
    expect(history("undo")).toBe(true);
    expect(view.state.doc.toString()).toBe(short + "\n\nAfter");
    expect(view.state.field(previewCellState)).toMatchObject({
      from: 0,
      to: short.length,
      row: 1,
      column: 2,
    });
  });
  it("does not attach a deleted checkpoint to a neighboring table", () => {
    const neighbor = short.replace("| A |", "| X |");
    const { view, history } = fixture(short + "\n\n" + neighbor);
    expect(editPreviewTable(view, "moveColumnLeft")).toBe(true);
    const end = view.state.field(previewCellState)!.to;
    view.dispatch({
      changes: { from: 0, to: end + 2 },
      annotations: Transaction.addToHistory.of(false),
    });
    history("undo");
    expect(view.state.field(previewCellState)).toBeNull();
    expect(() => getMarkdownFormattingContext(view.state)).not.toThrow();
  });
  it("retains a backward authored cell selection with valid history ranges", () => {
    const text = short.replace("| short |", "| first | second | **third** |");
    const { view, history } = fixture(text);
    const cell = tableCellRange(view.state, 0, text.length, 1, 2)!;
    view.dispatch({ selection: EditorSelection.single(cell.to, cell.from) });
    const originalSelection = view.state.selection;
    expect(editPreviewTable(view, "moveColumnLeft")).toBe(true);
    for (let i = 0; i < 3; i++) {
      expect(history("undo")).toBe(true);
      if (i === 0)
        expect(view.state.selection.eq(originalSelection)).toBe(true);
      expect(view.state.field(previewCellState)?.column).toBe(2);
      expect(() => getMarkdownFormattingContext(view.state)).not.toThrow();
      expect(history("redo")).toBe(true);
      for (const range of view.state.selection.ranges)
        expect(range.from).toBeLessThanOrEqual(range.to);
      expect(() => getMarkdownFormattingContext(view.state)).not.toThrow();
    }
  });
  it("restores a rectangular row selection and its omitted columns", () => {
    const { view, history } = fixture();
    const owner = view.state.field(previewCellState)!;
    const first = tableCellRange(view.state, 0, short.length, 1, 0)!;
    view.dispatch({
      selection: EditorSelection.cursor(first.from),
      effects: editPreviewCell.of({
        ...owner,
        column: 0,
        anchorColumn: 2,
        anchorRow: 1,
        selecting: true,
      }),
    });
    expect(editPreviewTable(view, "deleteRow")).toBe(true);
    for (let i = 0; i < 3; i++) {
      expect(history("undo")).toBe(true);
      expect(view.state.doc.toString()).toBe(short);
      expect(view.state.field(previewCellState)).toMatchObject({
        row: 1,
        column: 0,
        anchorColumn: 2,
        anchorRow: 1,
        selecting: true,
      });
      expect(history("redo")).toBe(true);
    }
  });
  it("does not mutate read-only or composing table state", () => {
    for (const readOnly of [false, true]) {
      const { view } = fixture(short, 1, 2, readOnly);
      if (!readOnly)
        view.dispatch({ effects: typingStyleComposition.of(true) });
      expect(editPreviewTable(view, "moveColumnLeft")).toBe(false);
      expect(runTableHistoryShortcut(view, key().event)).toBe(false);
      expect(view.state.doc.toString()).toBe(short);
      expect(view.state.field(previewCellState)?.column).toBe(2);
      expect(undoDepth(view.state)).toBe(0);
    }
  });
  for (const omitted of [false, true])
    for (const prefix of [false, true])
      it(`restores row/column through repeated undo, omitted=${omitted}, nonhistory prefix=${prefix}`, () => {
        const text = omitted
          ? short
          : short.replace("| short |", "| first | second | third |");
        const { view, history } = fixture(text);
        expect(editPreviewTable(view, "moveColumnLeft")).toBe(true);
        expect(view.state.field(previewCellState)?.column).toBe(1);
        const moved = view.state.doc.toString(),
          before = prefix ? "前文🙂\n\n" : "";
        if (prefix)
          view.dispatch({
            changes: { from: 0, insert: before },
            annotations: Transaction.addToHistory.of(false),
          });
        for (let i = 0; i < 3; i++) {
          expect(history("undo")).toBe(true);
          expect(view.state.doc.toString()).toBe(before + text);
          expect(view.state.field(previewCellState)).toMatchObject({
            from: before.length,
            row: 1,
            column: 2,
          });
          expect(history("redo")).toBe(true);
          expect(view.state.doc.toString()).toBe(before + moved);
          expect(view.state.field(previewCellState)).toMatchObject({
            from: before.length,
            row: 1,
            column: 1,
          });
        }
      });
  it.each([
    ["addColumnBefore", 2, 2],
    ["addColumnAfter", 2, 3],
    ["deleteColumn", 2, 1],
    ["moveColumnLeft", 2, 1],
    ["moveColumnRight", 1, 2],
    ["addRowBefore", 2, 2],
    ["addRowAfter", 2, 2],
    ["deleteRow", 2, 2],
    ["alignLeft", 2, 2],
    ["alignCenter", 2, 2],
    ["alignRight", 2, 2],
  ] as const)(
    "keeps logical ownership for %s",
    (command: TableEditCommand, column, afterColumn) => {
      const { view, history } = fixture(short, 1, column);
      expect(editPreviewTable(view, command)).toBe(true);
      const after = view.state.doc.toString();
      expect(view.state.field(previewCellState)?.column).toBe(afterColumn);
      expect(history("undo")).toBe(true);
      expect(view.state.doc.toString()).toBe(short);
      expect(view.state.field(previewCellState)).toMatchObject({
        row: 1,
        column,
      });
      expect(history("redo")).toBe(true);
      expect(view.state.doc.toString()).toBe(after);
      expect(view.state.field(previewCellState)?.column).toBe(afterColumn);
    },
  );
  it("does not add document history for cell navigation or an unchanged alignment", () => {
    const { view } = fixture();
    expect(editPreviewTable(view, "alignDefault")).toBe(true);
    expect(undoDepth(view.state)).toBe(0);
  });
  it("rejects a composition edit and preserves the original cell", () => {
    const { view } = fixture();
    Object.defineProperty(view, "composing", { value: true });
    expect(editPreviewTable(view, "moveColumnLeft")).toBe(false);
    expect(view.state.field(previewCellState)?.column).toBe(2);
    expect(undoDepth(view.state)).toBe(0);
  });
  it("carries inverse coordinates through source-mode undo and hybrid-mode redo", () => {
    const { view, history, rendering } = fixture();
    expect(editPreviewTable(view, "moveColumnLeft")).toBe(true);
    view.dispatch({
      effects: rendering.reconfigure(createEditorModeExtension("source")),
    });
    expect(view.state.field(previewCellState, false)).toBeUndefined();
    expect(history("undo")).toBe(true);
    view.dispatch({
      effects: rendering.reconfigure(createEditorModeExtension("hybrid")),
    });
    expect(history("redo")).toBe(true);
    expect(view.state.field(previewCellState)?.column).toBe(1);
    expect(history("undo")).toBe(true);
    expect(view.state.field(previewCellState)?.column).toBe(2);
  });
});
