import { ensureSyntaxTree } from "@codemirror/language";
import { EditorSelection, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { describe, expect, it, vi } from "vitest";
import { createSourceEditorState } from "./source-editor.js";
import {
  collectProgressiveDecorations,
  createEditorModeExtension,
} from "./progressive-rendering.js";
import { findTablePosition } from "./table.js";
import { editPreviewCell } from "./table-preview.js";

function blockRanges(state: EditorState) {
  const ranges: { from: number; to: number }[] = [];
  for (const set of state.facet(EditorView.decorations))
    if (typeof set !== "function")
      set.between(0, state.doc.length, (from, to, value) => {
        const spec = value.spec as { block?: boolean; widget?: unknown };
        if (spec.block && spec.widget) ranges.push({ from, to });
      });
  return ranges;
}

function fixture(prefix = "", rows = 120) {
  const continuation = prefix.replace("- ", "  ");
  const lines = [
    "Before",
    "",
    prefix + "| H | N | C |",
    continuation + "| --- | --- | --- |",
    ...Array.from(
      { length: rows },
      (_, i) => `${continuation}| r${i + 1} | v${i + 1} | c${i + 1} |`,
    ),
    "",
    "After",
  ];
  let state = createSourceEditorState({
    text: lines.join("\n"),
    mode: "hybrid",
  });
  expect(ensureSyntaxTree(state, state.doc.length, 1000)).not.toBeNull();
  state = state.update({
    selection: { anchor: state.doc.toString().indexOf("| H") + 2 },
  }).state;
  return { state, table: findTablePosition(state)!, rows };
}

describe("long table preview ownership", () => {
  for (const backward of [false, true])
    it(`scrolls a ${backward ? "backward" : "forward"} cell selection when the editor requests only its head`, () => {
      const { state: initial, table } = fixture();
      const at = initial.doc.toString().indexOf("v1");
      const state = initial.update({
        selection: EditorSelection.range(
          backward ? at + 2 : at,
          backward ? at : at + 2,
        ),
        effects: editPreviewCell.of({
          from: table.from,
          to: table.to,
          row: 1,
          column: 1,
        }),
      }).state;
      const scrollIntoView = vi.fn();
      const view = {
        state,
        dom: {
          querySelectorAll: () => [
            {
              dataset: { mdTableFrom: String(table.from) },
              querySelector: () => ({
                rows: [
                  { cells: [] },
                  { cells: [undefined, { scrollIntoView }] },
                ],
              }),
            },
          ],
        },
      } as unknown as EditorView;
      const options = {
        x: "nearest",
        y: "nearest",
        xMargin: 5,
        yMargin: 5,
      } as const;
      const handlers = state.facet(EditorView.scrollHandler),
        selection = state.selection.main;
      expect(
        handlers.some((handler) =>
          handler(view, EditorSelection.cursor(selection.head), options),
        ),
      ).toBe(true);
      expect(scrollIntoView).toHaveBeenCalledOnce();
      expect(
        handlers.some((handler) =>
          handler(view, EditorSelection.cursor(selection.head + 1), options),
        ),
      ).toBe(false);
      expect(
        handlers.some((handler) =>
          handler(
            view,
            EditorSelection.range(selection.anchor + 1, selection.head),
            options,
          ),
        ),
      ).toBe(false);
      expect(scrollIntoView).toHaveBeenCalledOnce();
    });

  it("provides one complete block directly to the editor layout and exposes active source", () => {
    const { state: selected, table } = fixture();
    expect(blockRanges(selected)).toEqual([]);
    const state = selected.update({ selection: { anchor: 0 } }).state;
    expect(blockRanges(state)).toEqual([
      { from: state.doc.lineAt(table.from).from, to: table.to },
    ]);
    expect(state.doc.toString()).toBe(selected.doc.toString());
  });

  it("maps a complete preview after prose insertion without retaining hidden source lines", () => {
    const { state: selected, table } = fixture("> - ");
    const state = selected.update({ selection: { anchor: 0 } }).state;
    const before = blockRanges(state);
    const next = state.update({
      changes: { from: 0, insert: "Intro\n\n" },
    }).state;
    expect(before).toEqual([
      { from: state.doc.lineAt(table.from).from, to: table.to },
    ]);
    expect(blockRanges(next)).toEqual(
      before.map((range) => ({ from: range.from + 7, to: range.to + 7 })),
    );
    expect(next.doc.toString()).toBe("Intro\n\n" + state.doc.toString());
  });

  it("keeps a validated active cell in a complete block when no published parse is available", () => {
    const text = "| H | N |\n| --- | --- |\n| r1 | v1 |";
    let state = EditorState.create({
      doc: text,
      extensions: [createEditorModeExtension("hybrid")],
    });
    expect(blockRanges(state)).toEqual([]);
    state = state.update({
      selection: { anchor: text.indexOf("v1") },
      effects: editPreviewCell.of({
        from: 0,
        to: text.length,
        row: 1,
        column: 1,
      }),
    }).state;
    expect(blockRanges(state)).toEqual([{ from: 0, to: text.length }]);
    expect(state.doc.toString()).toBe(text);
  });

  for (const prefix of ["", "> ", "- ", "> - "])
    for (const position of ["header", "middle", "last"] as const)
      it(`owns the complete ${prefix || "root"} table from a clipped ${position} viewport`, () => {
        const { state, table, rows } = fixture(prefix);
        const line = state.doc.line(
          position === "header"
            ? 3
            : position === "middle"
              ? 4 + rows / 2
              : 4 + rows,
        );
        const from = line.from + prefix.length + 2,
          to = Math.min(line.to, from + 4);
        const before = state.doc.toString(),
          selection = state.selection;
        const previews = collectProgressiveDecorations(state, from, to).filter(
          (spec) => spec.kind === "table-preview",
        );
        expect(previews).toEqual([
          {
            kind: "table-preview",
            from: table.from,
            to: table.to,
            table: { source: state.sliceDoc(table.from, table.to) },
          },
        ]);
        expect(previews[0]!.table!.source).toContain("r120");
        expect(state.doc.toString()).toBe(before);
        expect(state.selection.eq(selection)).toBe(true);
      });

  it("does not pull a table into a viewport that only touches its boundary", () => {
    const { state, table } = fixture();
    for (const [from, to] of [
      [0, table.from],
      [table.to, state.doc.length],
    ])
      expect(
        collectProgressiveDecorations(state, from, to).some(
          (spec) => spec.kind === "table-preview",
        ),
      ).toBe(false);
  });

  it("does not include a neighboring table outside the requested viewport", () => {
    const first = fixture().state.doc.toString();
    const state = createSourceEditorState({
      text: first + "\n\n| Other |\n| --- |\n| later |",
      mode: "hybrid",
    });
    expect(ensureSyntaxTree(state, state.doc.length, 1000)).not.toBeNull();
    const at = state.doc.line(64).from;
    const previews = collectProgressiveDecorations(state, at, at + 3).filter(
      (spec) => spec.kind === "table-preview",
    );
    expect(previews).toHaveLength(1);
    expect(previews[0]!.table!.source).toContain("r120");
    expect(previews[0]!.table!.source).not.toContain("Other");
  });
});
