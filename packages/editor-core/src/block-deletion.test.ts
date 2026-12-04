import { EditorSelection, type EditorState } from "@codemirror/state";
import { ensureSyntaxTree } from "@codemirror/language";
import { redo, undo } from "@codemirror/commands";
import type { EditorView } from "@codemirror/view";
import { expect, it } from "vitest";
import { createSourceEditorState } from "./source-editor.js";
import { prepareCurrentBlockDeletion } from "./block-deletion.js";
import { typingStyleComposition } from "./typing-style.js";

function at(text: string, mode: "source" | "hybrid" = "source") {
  const state = createSourceEditorState({ text, mode });
  ensureSyntaxTree(state, state.doc.length, 1000);
  return state.update({
    selection: EditorSelection.cursor(Math.max(0, text.indexOf("target")) + 2),
  }).state;
}
function deleted(state: EditorState) {
  const plan = prepareCurrentBlockDeletion(state);
  expect(plan.status).toBe("ready");
  if (plan.status !== "ready") throw Error("Block deletion unavailable");
  return state.update(plan.transaction).state;
}
for (const mode of ["source", "hybrid"] as const)
  for (const body of [
    "first target line\nsecond line",
    "## target **heading**",
    "target heading\n---",
    "```js\nconst target = 1;\n```",
    "    const target = 1;",
    "$$\nx + target\n$$",
    "| H | K |\n| --- | --- |\n| target | kept |",
    "<div>\ntarget\n</div>",
    "[target]: https://example.invalid",
  ])
    it(`block deletion ${mode} removes the complete construct: ${body}`, () => {
      expect(
        deleted(at(`Before\n\n${body}\n\nAfter`, mode)).doc.toString(),
      ).toBe("Before\n\nAfter");
    });
for (const [text, expected] of [
  [
    "Before\n\n- target\n  - child\n- kept\n\nAfter",
    "Before\n\n- kept\n\nAfter",
  ],
  ["- parent\n  - target\n  - kept\n- after", "- parent\n  - kept\n- after"],
  ["- parent\n\n  target paragraph\n\n- after", "- parent\n\n- after"],
  [
    "> Before\n>\n> target paragraph\n> continuation\n>\n> After",
    "> Before\n>\n> After",
  ],
  ["> - [x] target\n>   - child\n> - kept", "> - kept"],
  ["---\ntarget: yes\n---\n\nAfter", "After"],
  ["Before\n\ntarget", "Before\n"],
  ["target", ""],
  ["> Before\n>\n> ```js\n> target\n> ```\n>\n> After", "> Before\n>\n> After"],
  ["> Before\n>\n> $$\n> target\n> $$\n>\n> After", "> Before\n>\n> After"],
  ["- target\n-\n- after", "-\n- after"],
] as const)
  it(`block deletion keeps structural neighbors: ${text}`, () => {
    expect(deleted(at(text)).doc.toString()).toBe(expected);
  });
it("deletes an empty current block without consuming the next paragraph", () => {
  const state = at("Before\n\nAfter").update({
    selection: { anchor: 7 },
  }).state;
  expect(deleted(state).doc.toString()).toBe("Before\nAfter");
});
it("merges shared block ranges while retaining the main independent caret", () => {
  const state = at("first target\n\nsecond target\n\nThird").update({
    selection: EditorSelection.create(
      [
        EditorSelection.cursor(2),
        EditorSelection.cursor(5),
        EditorSelection.cursor(18),
      ],
      2,
    ),
  }).state;
  const next = deleted(state);
  expect(next.doc.toString()).toBe("Third");
  expect(next.selection.ranges).toHaveLength(1);
});
it("deletes every block touched by a directed selection, preserving endpoint ownership", () => {
  const text = "Before\n\nfirst target\n\nsecond\n\nAfter";
  for (const backward of [false, true]) {
    const a = text.indexOf("target"),
      b = text.indexOf("After");
    const state = at(text).update({
      selection: EditorSelection.range(backward ? b : a, backward ? a : b),
    }).state;
    expect(deleted(state).doc.toString()).toBe("Before\n\nAfter");
  }
});
it("does not mutate empty, read-only or composition states", () => {
  expect(
    prepareCurrentBlockDeletion(createSourceEditorState({ text: "" })).status,
  ).toBe("none");
  expect(
    prepareCurrentBlockDeletion(
      createSourceEditorState({ text: "target", readOnly: true }),
    ).status,
  ).toBe("none");
  const state = at("target");
  expect(
    prepareCurrentBlockDeletion(
      state.update({ effects: typingStyleComposition.of(true) }).state,
    ).status,
  ).toBe("none");
});
it("isolates deletion, subsequent input, undo and redo", () => {
  const initial = at("Before\n\ntarget\n\nAfter");
  let state = deleted(initial);
  const removed = state.doc.toString();
  state = state.update(state.replaceSelection("next")).state;
  const view = {
    get state() {
      return state;
    },
    dispatch(transaction: Parameters<EditorState["update"]>[0]) {
      state = state.update(transaction).state;
    },
  } as unknown as EditorView;
  expect(undo(view)).toBe(true);
  expect(state.doc.toString()).toBe(removed);
  expect(undo(view)).toBe(true);
  expect(state.doc.toString()).toBe(initial.doc.toString());
  expect(redo(view)).toBe(true);
  expect(state.doc.toString()).toBe(removed);
});
it("keeps separate block carets and their main range", () => {
  const text = "first target\n\nkept\n\nsecond target\n\nAfter";
  const state = at(text).update({
    selection: EditorSelection.create(
      [
        EditorSelection.cursor(3),
        EditorSelection.cursor(text.indexOf("second") + 3),
      ],
      1,
    ),
  }).state;
  const next = deleted(state);
  expect(next.doc.toString()).toBe("kept\n\nAfter");
  expect(next.selection.ranges.map((range) => range.head)).toEqual([0, 6]);
  expect(next.selection.mainIndex).toBe(1);
});
it("does not delete during the composition ending handoff", () => {
  const state = at("target").update({
    effects: typingStyleComposition.of(false),
  }).state;
  expect(prepareCurrentBlockDeletion(state).status).toBe("none");
});
for (const [next, body] of [
  ["> After", "After"],
  ["- kept", "kept"],
  ["## Next", "Next"],
  ["```js\nkeep()\n```", "keep()"],
  ["$$\nkeep\n$$", "keep"],
  ["| H | K |\n| --- | --- |\n| kept | body |", "H"],
] as const)
  it(`puts the deletion caret in the next block body: ${next}`, () => {
    const initial = at(`Before\n\ntarget\n\n${next}`);
    const result = deleted(initial);
    expect(result.doc.toString()).toBe(`Before\n\n${next}`);
    expect(result.selection.main.head).toBe(
      result.doc.toString().indexOf(body),
    );
  });
it("uses the end of a complete long formula when finding the next code body", () => {
  const code = "```js\nkeep()\n```\n\nAfter";
  const state = at(
    "Before\n\n$$\n" +
      "part\n\n".repeat(8000) +
      "target\n\nlast\n$$\n\n" +
      code,
  );
  const result = deleted(state);
  expect(result.doc.toString()).toBe("Before\n\n" + code);
  expect(result.selection.main.head).toBe(
    result.doc.toString().indexOf("keep()"),
  );
});
