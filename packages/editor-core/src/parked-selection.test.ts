import { isolateHistory, redo, undo } from "@codemirror/commands";
import {
  EditorSelection,
  EditorState,
  StateEffect,
  Text,
} from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { createSourceEditorState } from "./source-editor.js";
import { createSelectionEditWithPositions } from "./block-editing.js";
import { createSelectionInputTransaction } from "./selection-input.js";
import {
  setTypingStyles,
  typingStyleBits,
  typingStyleState,
} from "./typing-style.js";

const text = "**abcdefghijklmnop AB tail**";
const geometries = [
  [2, 5],
  [3, 7],
  [20, 27],
  [23, 26],
] as const;
function mixed(from: number, to: number, reverse: boolean, main = 3) {
  const parked = [...new Set([0, Math.floor(from / 2), text.length])].filter(
    (at) => at < from || at > to,
  );
  const ranges = [
    ...parked.map((at) => EditorSelection.cursor(at)),
    EditorSelection.range(reverse ? to : from, reverse ? from : to),
  ].sort((a, b) => a.from - b.from);
  return createSourceEditorState({ text, mode: "hybrid" }).update({
    effects: StateEffect.appendConfig.of(
      EditorState.allowMultipleSelections.of(true),
    ),
    selection: EditorSelection.create(ranges, main),
  }).state;
}

describe("mixed source carets across rewritten style marks", () => {
  for (const [from, to] of geometries)
    for (const reverse of [false, true]) {
      it(`retains each input and independent history at ${from}..${to}, reverse=${reverse}`, () => {
        const initial = mixed(from, to, reverse);
        const ranges = initial.selection.ranges;
        let expected = text;
        for (const range of [...ranges].reverse())
          expected =
            expected.slice(0, range.from) + "甲🙂" + expected.slice(range.to);
        const spec = createSelectionInputTransaction(
          initial,
          ranges.map(() => Text.of(["甲🙂"])),
          "type",
        );
        expect(spec).not.toBeNull();
        let next = initial.update(spec!).state;
        expect(next.doc.toString()).toBe(expected);
        expect(next.selection.ranges).toHaveLength(ranges.length);
        expect(next.selection.mainIndex).toBe(initial.selection.mainIndex);
        expect(
          undo({
            state: next,
            dispatch: (tx) => {
              next = tx.state;
            },
          }),
        ).toBe(true);
        expect(next.doc.toString()).toBe(text);
        expect(next.selection.eq(initial.selection)).toBe(true);
        expect(
          redo({
            state: next,
            dispatch: (tx) => {
              next = tx.state;
            },
          }),
        ).toBe(true);
        expect(next.doc.toString()).toBe(expected);
      });
    }

  it("keeps duplicate parked mappings in their original lanes", () => {
    const state = createSourceEditorState({ text, mode: "hybrid" }).update({
      selection: EditorSelection.single(2, 5),
    }).state;
    for (const placement of [false, true, "input"] as const) {
      const result = createSelectionEditWithPositions(
        state,
        "delete",
        placement,
        [0, 1, text.length],
      );
      expect(result).not.toBeNull();
      const next = state.update(result!.transaction).state;
      expect(next.doc.toString()).toBe("**defghijklmnop AB tail**");
      expect(result!.parked).toEqual([0, 0, next.doc.length]);
      expect(next.selection.main.head).toBe(0);
    }
  });

  it("keeps different pasted values associated with the original source ranges", () => {
    const initial = mixed(2, 5, false, 2);
    const values = ["before", "mark", "body", "after"];
    const spec = createSelectionInputTransaction(
      initial,
      values.map((value) => Text.of([value])),
      "paste",
    );
    expect(spec).not.toBeNull();
    const next = initial.update(spec!).state;
    expect(next.doc.toString()).toBe(
      "before*mark*bodydefghijklmnop AB tail**after",
    );
    expect(next.selection.mainIndex).toBe(2);
  });

  it("cuts a selection without deleting parked source characters", () => {
    const initial = mixed(2, 5, false);
    const spec = createSelectionInputTransaction(
      initial,
      initial.selection.ranges.map(() => Text.empty),
      "cut",
    );
    expect(spec).not.toBeNull();
    const next = initial.update(spec!).state;
    expect(next.doc.toString()).toBe("**defghijklmnop AB tail**");
    expect(next.selection.ranges.map((range) => range.head)).toEqual([
      0,
      1,
      2,
      next.doc.length,
    ]);
  });

  it("honors pending formatting exactly as a source transaction does", () => {
    const selection = mixed(2, 5, false).selection;
    const run = (mode: "source" | "hybrid") => {
      let state = createSourceEditorState({ text, mode }).update({
        effects: StateEffect.appendConfig.of(
          EditorState.allowMultipleSelections.of(true),
        ),
        selection,
      }).state;
      state = state.update({
        effects: setTypingStyles.of(
          selection.ranges.map((range) => ({
            at: range.head,
            flags: typingStyleBits.bold,
          })),
        ),
      }).state;
      const before = state;
      state = state.update({
        ...state.replaceSelection(Text.of(["X"])),
        userEvent: "input.type",
        annotations: isolateHistory.of("full"),
      }).state;
      const typed = {
        text: state.doc.toString(),
        selection: {
          mainIndex: state.selection.mainIndex,
          ranges: state.selection.ranges.map((range) => ({
            anchor: range.anchor,
            head: range.head,
            assoc: range.assoc,
          })),
        },
        styles: state.field(typingStyleState),
      };
      expect(
        undo({
          state,
          dispatch: (tx) => {
            state = tx.state;
          },
        }),
      ).toBe(true);
      expect(state.doc.toString()).toBe(before.doc.toString());
      expect(state.selection.eq(before.selection)).toBe(true);
      return typed;
    };
    expect(run("hybrid")).toEqual(run("source"));
  });

  it("preserves the caller's caret intent for paired source insertions", () => {
    const state = mixed(2, 5, false);
    const replacement = state.changeByRange((range) => {
      const insert = "`" + state.sliceDoc(range.from, range.to) + "`";
      return {
        changes: { from: range.from, to: range.to, insert },
        range: EditorSelection.cursor(range.from + 1),
      };
    });
    const expected = state.update({ ...replacement, filter: false }).state;
    const next = state.update({
      ...replacement,
      userEvent: "input.type",
    }).state;
    expect(next.doc.toString()).toBe(expected.doc.toString());
    expect(next.selection.eq(expected.selection)).toBe(true);
  });
});
