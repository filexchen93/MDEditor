import { EditorSelection } from "@codemirror/state";
import { ensureSyntaxTree } from "@codemirror/language";
import { redo, undo, undoDepth } from "@codemirror/commands";
import { expect, it } from "vitest";
import type { EditorView } from "@codemirror/view";
import { createSourceEditorState } from "./source-editor.js";
import {
  prepareContextSelection,
  type ContextSelection,
} from "./context-selection.js";

function at(text: string, part: string, backward = false) {
  let state = createSourceEditorState({ text, mode: "source" });
  const from = text.indexOf(part);
  expect(from).toBeGreaterThanOrEqual(0);
  ensureSyntaxTree(state, state.doc.length, 1000);
  state = state.update({
    selection: EditorSelection.range(
      backward ? from + part.length : from,
      backward ? from : from + part.length,
    ),
  }).state;
  return state;
}
for (const backward of [false, true]) {
  it(`line selection preserves direction=${backward}, source prefixes and endpoint ownership`, () => {
    let state = at("before\n> - [ ] 中文🙂 text\nafter", "中文🙂", backward);
    state = state.update(prepareContextSelection(state, "line")!).state;
    expect(
      state.sliceDoc(state.selection.main.from, state.selection.main.to),
    ).toBe("> - [ ] 中文🙂 text\n");
    expect(state.selection.main.anchor > state.selection.main.head).toBe(
      backward,
    );
    const again = state.update(prepareContextSelection(state, "line")!).state;
    expect(again.selection.eq(state.selection)).toBe(true);
  });
  it(`scope selection preserves nested direction=${backward} without becoming parent syntax`, () => {
    let state = at("Before **outer *inner* end** after", "inner", backward);
    state = state.update(prepareContextSelection(state, "scope")!).state;
    expect(
      state.sliceDoc(state.selection.main.from, state.selection.main.to),
    ).toBe("*inner*");
    expect(state.selection.main.anchor > state.selection.main.head).toBe(
      backward,
    );
    const again = state.update(prepareContextSelection(state, "scope")!).state;
    expect(again.selection.eq(state.selection)).toBe(true);
  });
}
for (const [text, part, want] of [
  ["before\ncurrent\nafter", "current", "current\n"],
  ["before\n\nafter", "", "before\n"],
  ["final", "final", "final"],
  ["", "", ""],
] as const)
  it(`line source boundary: ${JSON.stringify(text)}`, () => {
    let state = at(text, part);
    state = state.update({
      selection: { anchor: state.selection.main.from },
    }).state;
    state = state.update(prepareContextSelection(state, "line")!).state;
    expect(
      state.sliceDoc(state.selection.main.from, state.selection.main.to),
    ).toBe(want);
  });
for (const [text, part, want] of [
  ["text **bold** after", "bold", "**bold**"],
  ["text ~~gone~~ after", "gone", "~~gone~~"],
  ["text <u>under</u> after", "under", "<u>under</u>"],
  ["text `a.b()` after", "a.b()", "`a.b()`"],
  [
    "text [label](https://example.com) after",
    "label",
    "[label](https://example.com)",
  ],
  ["text ![alt](image.png) after", "alt", "![alt](image.png)"],
  ["text $x+y$ after", "x+y", "$x+y$"],
  [
    "before\n\nfirst line\nsecond line\n\nafter",
    "first",
    "first line\nsecond line",
  ],
  ["# Heading **bold**", "Heading", "# Heading **bold**"],
  [
    "before\n\n```js\nconst value = 1;\n```\n\nafter",
    "value",
    "```js\nconst value = 1;\n```",
  ],
  ["before\n\n$$\nx+y\n$$\n\nafter", "x+y", "$$\nx+y\n$$"],
] as const)
  it(`scope selects complete Markdown construct: ${want}`, () => {
    let state = at(text, part);
    state = state.update(prepareContextSelection(state, "scope")!).state;
    expect(
      state.sliceDoc(state.selection.main.from, state.selection.main.to),
    ).toBe(want);
  });
it("scope contains an existing selection spanning nested styles", () => {
  let state = at("**before *inside* after**", "before *inside");
  state = state.update(prepareContextSelection(state, "scope")!).state;
  expect(
    state.sliceDoc(state.selection.main.from, state.selection.main.to),
  ).toBe("**before *inside* after**");
});
it("a range across blocks never contracts to its first paragraph", () => {
  const state = at("first\n\nsecond", "rst\n\nsec");
  expect(
    state
      .update(prepareContextSelection(state, "scope")!)
      .state.selection.eq(state.selection),
  ).toBe(true);
});
for (const kind of ["line", "scope"] as const)
  it(`${kind} preserves disjoint cursors and the main cursor`, () => {
    let state = createSourceEditorState({
      text: "**one**\n\n*two*",
      mode: "source",
    });
    ensureSyntaxTree(state, state.doc.length, 1000);
    state = state.update({
      selection: EditorSelection.create(
        [EditorSelection.cursor(3), EditorSelection.cursor(11)],
        1,
      ),
    }).state;
    state = state.update(prepareContextSelection(state, kind)!).state;
    expect(state.selection.ranges).toHaveLength(2);
    expect(state.selection.mainIndex).toBe(1);
    expect(
      state.selection.ranges.map((r) => state.sliceDoc(r.from, r.to)),
    ).toEqual(kind === "line" ? ["**one**\n", "*two*"] : ["**one**", "*two*"]);
  });
for (const kind of ["line", "scope"] as const)
  it(`${kind} is allowed in read-only state without a document change`, () => {
    let state = createSourceEditorState({
      text: "**value**",
      mode: "source",
      readOnly: true,
    });
    state = state.update({ selection: { anchor: 3 } }).state;
    const transaction = state.update(prepareContextSelection(state, kind)!);
    expect(transaction.docChanged).toBe(false);
    expect(transaction.state.doc.toString()).toBe("**value**");
  });
for (const kind of ["line", "scope"] as readonly ContextSelection[])
  it(`${kind} selection adds no document undo step and subsequent typing undoes`, () => {
    let state = at("before\n\n**value**\n\nafter", "value");
    const depth = undoDepth(state);
    state = state.update(prepareContextSelection(state, kind)!).state;
    expect(undoDepth(state)).toBe(depth);
    const prior = state.doc.toString();
    state = state.update(state.replaceSelection("replacement")).state;
    const typed = state.doc.toString();
    const view = {
      get state() {
        return state;
      },
      dispatch: (tr: Parameters<typeof state.update>[0]) => {
        state = state.update(tr).state;
      },
    } as unknown as EditorView;
    expect(undo(view)).toBe(true);
    expect(state.doc.toString()).toBe(prior);
    expect(redo(view)).toBe(true);
    expect(state.doc.toString()).toBe(typed);
  });

it("long block math scope includes its closing fence beyond parser lookahead", () => {
  const text = "$$\n" + "x + ".repeat(30000) + "\n$$";
  let state = createSourceEditorState({ text, mode: "source" });
  ensureSyntaxTree(state, state.doc.length, 1000);
  for (const position of [10000, 110000])
    for (const backward of [false, true]) {
      state = state.update({
        selection: EditorSelection.range(
          backward ? position + 4 : position,
          backward ? position : position + 4,
        ),
      }).state;
      const selected = state.update(
        prepareContextSelection(state, "scope")!,
      ).state;
      expect(
        selected.sliceDoc(
          selected.selection.main.from,
          selected.selection.main.to,
        ),
      ).toBe(text);
      expect(
        selected.selection.main.anchor > selected.selection.main.head,
      ).toBe(backward);
    }
});
it("dollars inside inline code remain owned by the complete code span", () => {
  let state = at("`literal $x$`", "x");
  state = state.update(prepareContextSelection(state, "scope")!).state;
  expect(
    state.sliceDoc(state.selection.main.from, state.selection.main.to),
  ).toBe("`literal $x$`");
});
