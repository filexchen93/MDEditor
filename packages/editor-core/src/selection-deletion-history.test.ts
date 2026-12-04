import { afterEach, expect, it, vi } from "vitest";
const unavailable = vi.hoisted(() => ({
  enabled: false,
  original: "",
  hit: false,
}));
vi.mock("@codemirror/language", async (original) => {
  const actual = await original<typeof import("@codemirror/language")>();
  return {
    ...actual,
    ensureSyntaxTree: (...args: Parameters<typeof actual.ensureSyntaxTree>) => {
      if (
        unavailable.enabled &&
        !unavailable.hit &&
        args[0].doc.toString() !== unavailable.original
      ) {
        unavailable.hit = true;
        return null;
      }
      return actual.ensureSyntaxTree(...args);
    },
  };
});
import { undo, redo } from "@codemirror/commands";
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
import { createSourceEditorState } from "./source-editor.js";

afterEach(() => {
  unavailable.enabled = false;
  unavailable.hit = false;
});
const cases = [
  ["**ABCD**", "ABCD"],
  ["- [x] **ABCD**", "ABCD"],
  ["alpha", "alpha"],
  ['[Before ](one.md "title")ABCD after', "ABCD"],
  ["`Before `ABCD after", "ABCD"],
  ["Before **ABCD** after", "ABCD"],
  ['Before [ABCD](one.md "title") after', "ABCD"],
  ["Before **ABCD** after", "BC"],
  ['Before [ABCD](one.md "title") after', "BC"],
  ["Before `ABCD` after", "BC"],
  ['Before [ABCD](one.md "title") after', "AB"],
  ["Before `ABCD` after", "AB"],
  ["Before **ABCD** after", "AB"],
  ["Before *ABCD* after", "BC"],
  ["Before ~~ABCD~~ after", "BC"],
  ["Before <u>ABCD</u> after", "BC"],
  ["Before ***ABCD*** after", "BC"],
  ['Before [ABCD][ref] after\n\n[ref]: one.md "title"', "AB"],
  ['Before [ABCD][ref] after\n\n[ref]: one.md "title"', "BC"],
] as const;
function html(text: string) {
  let value = marked
    .parse(text, { async: false })
    .replaceAll(/<!---->/gu, "")
    .trim();
  for (;;) {
    const next = value
      .replace(/(<a\b[^>]*>)(.*?)<\/a>\1(.*?)<\/a>/gu, "$1$2$3</a>")
      .replace(/<\/(strong|em|del|code)><\1>/gu, "");
    if (next === value) return value;
    value = next;
  }
}
function run(
  text: string,
  selected: readonly [number, number][],
  reverse: boolean,
  key: string,
  fault: boolean,
) {
  unavailable.enabled = false;
  let state = createSourceEditorState({ text, mode: "hybrid" }).update({
    effects: StateEffect.appendConfig.of(
      EditorState.allowMultipleSelections.of(true),
    ),
    selection: EditorSelection.create(
      selected.map(([from, to]) =>
        EditorSelection.range(reverse ? to : from, reverse ? from : to),
      ),
      selected.length - 1,
    ),
  }).state;
  const initial = state;
  unavailable.original = text;
  unavailable.hit = false;
  unavailable.enabled = fault;
  const view = {
    get state() {
      return state;
    },
    composing: false,
    dispatch(tx: Transaction | TransactionSpec) {
      state = "state" in tx ? tx.state : state.update(tx).state;
    },
  } as unknown as EditorView;
  expect(
    state
      .facet(keymap)
      .flat()
      .filter((binding) => binding.key === key)
      .some((binding) => binding.run?.(view)),
  ).toBe(true);
  const deleted = state;
  unavailable.enabled = false;
  expect(undo(view)).toBe(true);
  expect(state.doc.toString()).toBe(text);
  expect(state.selection.eq(initial.selection)).toBe(true);
  expect(redo(view)).toBe(true);
  expect(state.doc.toString()).toBe(deleted.doc.toString());
  expect(state.selection.eq(deleted.selection)).toBe(true);
  state = state.update({
    ...state.replaceSelection(Text.of(["中文🙂"])),
    userEvent: "input.type",
  }).state;
  const typed = state.doc.toString();
  expect(undo(view)).toBe(true);
  expect(state.doc.toString()).toBe(deleted.doc.toString());
  expect(undo(view)).toBe(true);
  expect(state.doc.toString()).toBe(text);
  expect(redo(view)).toBe(true);
  expect(state.doc.toString()).toBe(deleted.doc.toString());
  expect(redo(view)).toBe(true);
  expect(state.doc.toString()).toBe(typed);
  return {
    deleted: deleted.doc.toString(),
    ranges: deleted.selection.ranges.map((r) => ({
      anchor: r.anchor,
      head: r.head,
    })),
    mainIndex: deleted.selection.mainIndex,
    typed: html(typed),
    hit: unavailable.hit,
  };
}
for (const key of ["Backspace", "Delete"])
  for (const reverse of [false, true]) {
    it.each(cases)(
      `${key} after an interrupted parse retains source, style and undo for %j, reverse=${reverse}`,
      (text, selected) => {
        const from = text.indexOf(selected),
          ranges: [number, number][] = [[from, from + selected.length]];
        const normal = run(text, ranges, reverse, key, false),
          recovered = run(text, ranges, reverse, key, true);
        expect(recovered.hit).toBe(true);
        expect({ ...recovered, hit: false }).toEqual(normal);
      },
    );
    it(`${key} restores mixed link/bold carets and typing after an interrupted parse, reverse=${reverse}`, () => {
      const text = '[Before ](old.md "old")ABCD after\n\nBefore **EFGH** after';
      const a = text.indexOf("ABCD"),
        b = text.indexOf("FG"),
        ranges: [number, number][] = [
          [a, a + 4],
          [b, b + 2],
        ];
      const normal = run(text, ranges, reverse, key, false),
        recovered = run(text, ranges, reverse, key, true);
      expect(recovered.hit).toBe(true);
      expect({ ...recovered, hit: false }).toEqual(normal);
    });
  }
