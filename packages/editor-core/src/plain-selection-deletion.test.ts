import { history, redo, undo } from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import { ensureSyntaxTree } from "@codemirror/language";
import { EditorSelection, EditorState, Text } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { createSelectionEditWithPositions } from "./block-editing.js";
import { createSelectionInputTransaction } from "./selection-input.js";
import { createSourceEditorState } from "./source-editor.js";

describe("plain paragraph selection deletion", () => {
  function tracked(
    text: string,
    ranges: readonly (readonly [number, number])[],
  ) {
    const parsed: string[] = [];
    const state = EditorState.create({
      doc: text,
      selection: EditorSelection.create(
        ranges.map(([anchor, head]) => EditorSelection.range(anchor, head)),
        ranges.length - 1,
      ),
      extensions: [
        history(),
        EditorState.allowMultipleSelections.of(true),
        markdown({
          extensions: [
            {
              wrap(inner, input) {
                parsed.push(input.read(0, input.length));
                return inner;
              },
            },
          ],
        }),
      ],
    });
    expect(ensureSyntaxTree(state, text.length, 1000)).not.toBeNull();
    parsed.length = 0;
    return { state, parsed };
  }

  it.each([false, true, "input"] as const)(
    "deletes reverse and multiple selections without temporary parsing, placement=%s",
    (placement) => {
      const text = "abcdefghijklmnop AB CD EF GH tail";
      const { state, parsed } = tracked(text, [
        [20, 18],
        [26, 24],
      ]);
      const edit = createSelectionEditWithPositions(
        state,
        "delete",
        placement,
        [0, 22, text.length],
      );
      expect(edit).not.toBeNull();
      // Observe parser inputs rather than impose a machine-dependent time limit.
      expect(parsed).toEqual([]);
      let next = state.update(edit!.transaction).state;
      expect(next.doc.toString()).toBe(
        text.slice(0, 18) + text.slice(20, 24) + text.slice(26),
      );
      expect(next.selection.ranges.map((range) => range.head)).toEqual([
        18, 22,
      ]);
      expect(next.selection.mainIndex).toBe(1);
      expect(edit!.parked).toEqual([0, 20, text.length - 4]);
      expect(
        undo({
          state: next,
          dispatch: (transaction) => {
            next = transaction.state;
          },
        }),
      ).toBe(true);
      expect(next.doc.toString()).toBe(text);
      expect(next.selection.eq(state.selection)).toBe(true);
      expect(
        redo({
          state: next,
          dispatch: (transaction) => {
            next = transaction.state;
          },
        }),
      ).toBe(true);
      expect(next.doc.toString()).toBe(
        text.slice(0, 18) + text.slice(20, 24) + text.slice(26),
      );
    },
  );

  it("keeps formatted text on the balanced deletion path", () => {
    const text = "abcdefghijklmnop **ABCD** tail";
    const { state, parsed } = tracked(text, [
      [text.indexOf("BC"), text.indexOf("BC") + 2],
    ]);
    const edit = createSelectionEditWithPositions(state, "delete", "input");
    expect(edit).not.toBeNull();
    expect(parsed.some((input) => input.includes("\n"))).toBe(true);
    expect(state.update(edit!.transaction).state.doc.toString()).toBe(
      "abcdefghijklmnop **A**<!---->**D** tail",
    );
  });

  it("preserves Unicode input and one independent undo in a long paragraph", () => {
    const text = "中文🙂 " + "a".repeat(1024 * 1024);
    const state = createSourceEditorState({ text, mode: "hybrid" }).update({
      selection: EditorSelection.range(text.length, text.length - 1),
    }).state;
    expect(ensureSyntaxTree(state, text.length, 1000)).not.toBeNull();
    const transaction = createSelectionInputTransaction(
      state,
      [Text.of(["甲🙂"])],
      "type",
    );
    expect(transaction).not.toBeNull();
    let next = state.update(transaction!).state;
    expect(next.doc.toString()).toBe(text.slice(0, -1) + "甲🙂");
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

  it("uses the structural path when deleting the prefix exposes indentation", () => {
    const text = "abcdefghijklmnop    code";
    const { state, parsed } = tracked(text, [[0, 16]]);
    const edit = createSelectionEditWithPositions(state, "delete", "input");
    expect(edit).not.toBeNull();
    expect(parsed.length).toBeGreaterThan(0);
    const next = state.update(edit!.transaction).state;
    expect(next.doc.toString()).toBe("    code");
    const tree = ensureSyntaxTree(next, next.doc.length, 1000);
    expect(tree?.topNode.firstChild?.name).toBe("CodeBlock");
  });
});
