import { redo, undo } from "@codemirror/commands";
import {
  EditorSelection,
  EditorState,
  StateEffect,
  Text,
  type Transaction,
  type TransactionSpec,
} from "@codemirror/state";
import { keymap, type EditorView } from "@codemirror/view";
import { marked } from "marked";
import { describe, expect, it } from "vitest";
import { createSourceEditorState } from "./source-editor.js";

function html(text: string) {
  let value = marked
    .parse(text, { async: false })
    .replaceAll(/<!---->/gu, "")
    .trim();
  for (;;) {
    const merged = value
      .replace(/(<a\b[^>]*>)(.*?)<\/a>\1(.*?)<\/a>/gu, "$1$2$3</a>")
      .replace(/<\/(strong|em|del|code)><\1>/gu, "");
    if (merged === value) return value;
    value = merged;
  }
}
function press(state: EditorState, key: "Backspace" | "Delete") {
  let next = state;
  const view = {
    get state() {
      return next;
    },
    composing: false,
    dispatch(tx: Transaction | TransactionSpec) {
      next = "state" in tx ? tx.state : next.update(tx).state;
    },
  } as unknown as EditorView;
  const handled = state
    .facet(keymap)
    .flat()
    .filter((binding) => binding.key === key)
    .some((binding) => binding.run?.(view));
  expect(handled).toBe(true);
  return next;
}

const cases = [
  {
    text: "**ABCD**",
    selected: "ABCD",
    expected: (value: string) => value,
  },
  {
    text: "- [x] **ABCD**",
    selected: "ABCD",
    expected: (value: string) => `- [x] ${value}`,
  },
  {
    text: "alpha",
    selected: "alpha",
    expected: (value: string) => value,
  },
  {
    text: '[Before ](one.md "title")ABCD after',
    selected: "ABCD",
    expected: (value: string) => `[Before ](one.md "title")${value} after`,
  },
  {
    text: "`Before `ABCD after",
    selected: "ABCD",
    expected: (value: string) => `\`Before \`${value} after`,
  },
  {
    text: "Before **ABCD** after",
    selected: "ABCD",
    expected: (value: string) => `Before **${value}** after`,
  },
  {
    text: 'Before [ABCD](one.md "title") after',
    selected: "ABCD",
    expected: (value: string) => `Before ${value} after`,
  },
  {
    text: "Before **ABCD** after",
    selected: "BC",
    expected: (value: string) => `Before **A${value}D** after`,
  },
  {
    text: 'Before [ABCD](one.md "title") after',
    selected: "BC",
    expected: (value: string) => `Before [A${value}D](one.md "title") after`,
  },
  {
    text: "Before `ABCD` after",
    selected: "BC",
    expected: (value: string) => `Before \`A${value}D\` after`,
  },
  {
    text: 'Before [ABCD](one.md "title") after',
    selected: "AB",
    expected: (value: string) => `Before [${value}CD](one.md "title") after`,
  },
  {
    text: "Before `ABCD` after",
    selected: "AB",
    expected: (value: string) => `Before \`${value}CD\` after`,
  },
  {
    text: "Before **ABCD** after",
    selected: "AB",
    expected: (value: string) => `Before **${value}CD** after`,
  },
];

describe("selection deletion and continued typing", () => {
  for (const key of ["Backspace", "Delete"] as const) {
    for (const composing of [false, true])
      it(`${key} skips ${composing ? "composition" : "read-only"} selection deletion`, () => {
        const initial = createSourceEditorState({
          text: "**ABCD**",
          mode: "hybrid",
          readOnly: !composing,
        }).update({ selection: EditorSelection.range(2, 6) }).state;
        let dispatched = false;
        const view = {
          state: initial,
          composing,
          dispatch() {
            dispatched = true;
          },
        } as unknown as EditorView;
        const binding = initial
          .facet(keymap)
          .flat()
          .find((item) => item.key === key)!;
        expect(binding.run?.(view)).toBe(false);
        expect(dispatched).toBe(false);
        expect(initial.doc.toString()).toBe("**ABCD**");
      });
    for (const reverse of [false, true]) {
      it(`${key} keeps Source deletion literal, reverse=${reverse}`, () => {
        const text = "Before **ABCD** after";
        const from = text.indexOf("ABCD");
        const initial = createSourceEditorState({
          text,
          mode: "source",
        }).update({
          selection: EditorSelection.range(
            reverse ? from + 4 : from,
            reverse ? from : from + 4,
          ),
        }).state;
        const deleted = press(initial, key);
        expect(deleted.doc.toString()).toBe(text.replace("ABCD", ""));
        const typed = deleted.update({
          ...deleted.replaceSelection(Text.of(["X"])),
          userEvent: "input.type",
        }).state;
        expect(typed.doc.toString()).toBe(text.replace("ABCD", "X"));
      });
      it(`${key} restores mixed selection carets and styles on redo, reverse=${reverse}`, () => {
        const text =
          '[Before ](old.md "old")ABCD after\n\nBefore **EFGH** after';
        const a = text.indexOf("ABCD");
        const b = text.indexOf("FG");
        const initial = createSourceEditorState({
          text,
          mode: "hybrid",
        }).update({
          effects: StateEffect.appendConfig.of(
            EditorState.allowMultipleSelections.of(true),
          ),
          selection: EditorSelection.create(
            [
              EditorSelection.range(reverse ? a + 4 : a, reverse ? a : a + 4),
              EditorSelection.range(reverse ? b + 2 : b, reverse ? b : b + 2),
            ],
            1,
          ),
        }).state;
        const deleted = press(initial, key);
        let next = deleted;
        expect(next.selection.mainIndex).toBe(1);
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
        expect(next.selection.eq(deleted.selection)).toBe(true);
        next = next.update({
          ...next.replaceSelection(Text.of(["中文🙂"])),
          userEvent: "input.type",
        }).state;
        expect(html(next.doc.toString())).toBe(
          html(text.replace("ABCD", "中文🙂").replace("FG", "中文🙂")),
        );
      });
    }
  }
  for (const key of ["Backspace", "Delete"] as const)
    for (const reverse of [false, true])
      for (const item of cases)
        it(`${key} resumes ${item.selected} in ${item.text}, reverse=${reverse}`, () => {
          const from = item.text.indexOf(item.selected);
          const to = from + item.selected.length;
          const initial = createSourceEditorState({
            text: item.text,
            mode: "hybrid",
          }).update({
            selection: EditorSelection.range(
              reverse ? to : from,
              reverse ? from : to,
            ),
          }).state;
          const deleted = press(initial, key);
          const value = "中文🙂";
          let next = deleted.update({
            ...deleted.replaceSelection(Text.of([value])),
            userEvent: "input.type",
          }).state;
          expect(html(next.doc.toString())).toBe(html(item.expected(value)));
          const continued = next.doc.toString();
          expect(
            undo({
              state: next,
              dispatch: (tx) => {
                next = tx.state;
              },
            }),
          ).toBe(true);
          expect(next.doc.toString()).toBe(deleted.doc.toString());
          expect(next.selection.eq(deleted.selection)).toBe(true);
          expect(
            undo({
              state: next,
              dispatch: (tx) => {
                next = tx.state;
              },
            }),
          ).toBe(true);
          expect(next.doc.toString()).toBe(item.text);
          expect(next.selection.eq(initial.selection)).toBe(true);
          expect(
            redo({
              state: next,
              dispatch: (tx) => {
                next = tx.state;
              },
            }),
          ).toBe(true);
          expect(next.doc.toString()).toBe(deleted.doc.toString());
          expect(next.selection.eq(deleted.selection)).toBe(true);
          const retyped = next.update({
            ...next.replaceSelection(Text.of([value])),
            userEvent: "input.type",
          }).state;
          expect(html(retyped.doc.toString())).toBe(html(item.expected(value)));
          let branch = retyped;
          for (let step = 0; step < 2; step++)
            expect(
              undo({
                state: branch,
                dispatch: (tx) => {
                  branch = tx.state;
                },
              }),
            ).toBe(true);
          expect(branch.doc.toString()).toBe(item.text);
          // CodeMirror restores a collapsed caret on this second undo cycle.
          expect(branch.selection.ranges.every((range) => range.empty)).toBe(
            true,
          );
          expect(
            redo({
              state: next,
              dispatch: (tx) => {
                next = tx.state;
              },
            }),
          ).toBe(true);
          expect(next.doc.toString()).toBe(continued);
        });
});
