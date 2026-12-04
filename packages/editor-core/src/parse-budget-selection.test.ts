import { ensureSyntaxTree } from "@codemirror/language";
import { undo } from "@codemirror/commands";
import {
  EditorSelection,
  type EditorState,
  type TransactionSpec,
} from "@codemirror/state";
import { expect, it, vi } from "vitest";
import { createSourceEditorState } from "./source-editor.js";
import { createSelectionEditTransaction } from "./block-editing.js";
import { caretStyleFlags, typingStyleBits } from "./typing-style.js";

const text =
  "- before\n\n  | H | N |\n  | --- | ---: |\n  | **ABCD** | 1 |\n\n  *EFGH*\n\nEnd";
const expected =
  "- before\n\n  | H | N |\n  | --- | ---: |\n  | **AB<br>** |  |\n\n  *GH*\n\nEnd";
for (const step of [25, 100])
  for (const kind of ["paragraph", "line"] as const) {
    it(`preserves selection editing after ${step}ms parse steps for ${kind}`, () => {
      let initial: EditorState;
      let spec: TransactionSpec | null = null;
      let clock = Date.now();
      try {
        // A clock step makes parser deadlines reproducible without sleeping or
        // changing production budgets. There is no concurrent work in this test.
        vi.spyOn(Date, "now").mockImplementation(() => (clock += step));
        initial = createSourceEditorState({ text, mode: "hybrid" }).update({
          selection: EditorSelection.range(
            text.indexOf("GH"),
            text.indexOf("CD"),
          ),
        }).state;
        expect(() => {
          spec = createSelectionEditTransaction(initial, kind);
        }).not.toThrow();
      } finally {
        vi.restoreAllMocks();
      }
      expect(initial!.doc.toString()).toBe(text);
      if (spec) expect(initial!.update(spec).newDoc.toString()).toBe(expected);
      // Once parsing is ready the same source/selection must remain editable,
      // with full style, original positions and one independent undo.
      expect(
        ensureSyntaxTree(initial!, initial!.doc.length, 1000),
      ).not.toBeNull();
      const ready = createSelectionEditTransaction(initial!, kind);
      expect(ready).not.toBeNull();
      let next = initial!.update(ready!).state;
      expect(next.doc.toString()).toBe(expected);
      expect(ensureSyntaxTree(next, next.doc.length, 1000)).not.toBeNull();
      expect(
        caretStyleFlags(next, next.selection.main.head) & typingStyleBits.bold,
      ).toBe(typingStyleBits.bold);
      expect(
        undo({
          state: next,
          dispatch(transaction) {
            next = transaction.state;
          },
        }),
      ).toBe(true);
      expect(next.doc.toString()).toBe(text);
      expect(next.selection.eq(initial!.selection)).toBe(true);
    });
  }
