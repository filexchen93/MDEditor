import { EditorSelection, type EditorState } from "@codemirror/state";
import { ensureSyntaxTree } from "@codemirror/language";
import { redo, undo } from "@codemirror/commands";
import type { EditorView } from "@codemirror/view";
import { expect, it } from "vitest";
import { createSourceEditorState } from "./source-editor.js";
import { typingStyleComposition, typingStyleState } from "./typing-style.js";
import {
  matchWordDeletionShortcut,
  prepareCurrentWordDeletion,
} from "./word-editing.js";

function at(text: string, mode: "source" | "hybrid" = "source") {
  let state = createSourceEditorState({ text, mode });
  ensureSyntaxTree(state, state.doc.length, 1000);
  state = state.update({
    selection: EditorSelection.cursor(text.indexOf("target") + 2),
  }).state;
  return state;
}
function deleted(state: EditorState) {
  const plan = prepareCurrentWordDeletion(state);
  expect(plan.status).toBe("ready");
  if (plan.status !== "ready") throw Error("Word deletion unavailable");
  return state.update(plan.transaction).state;
}
for (const mode of ["source", "hybrid"] as const)
  for (const text of [
    "prefix target suffix",
    "prefix **first target last** suffix",
    "> - [x] first target last\n>   continuation",
    "```js\nconst target = 1;\n```",
    "$$\nx + target\n$$",
    "| A | B |\n| --- | --- |\n| first target last | other |",
  ])
    it(`word deletion ${mode} keeps unrelated source: ${text}`, () => {
      const original = at(text, mode);
      const expected =
        mode === "hybrid" && text.includes("**first target last**")
          ? text.replace("**first target last**", "**first**  **last**")
          : text.replace("target", "");
      expect(deleted(original).doc.toString()).toBe(expected);
      expect(original.doc.toString()).toBe(text);
    });
it("word deletion preserves parked carets, main range and selected direction", () => {
  let state = at("prefix target suffix  \nsecond target end");
  state = state.update({
    selection: EditorSelection.create(
      [
        EditorSelection.cursor(2),
        EditorSelection.range(10, 8),
        EditorSelection.cursor(21),
      ],
      1,
    ),
  }).state;
  const next = deleted(state);
  expect(next.doc.toString()).toBe(" tget suffix  \nsecond target end");
  expect(next.selection.mainIndex).toBe(1);
});
it("word deletion uses editor word boundaries for Chinese and leaves emoji alone", () => {
  const text = "前文 目标 后文 🙂";
  let state = createSourceEditorState({ text });
  state = state.update({ selection: EditorSelection.cursor(4) }).state;
  expect(deleted(state).doc.toString()).toBe("前文  后文 🙂");
  state = state.update({
    selection: EditorSelection.cursor(text.length - 1),
  }).state;
  expect(prepareCurrentWordDeletion(state).status).toBe("none");
});
it("word deletion respects read-only state and whitespace", () => {
  expect(
    prepareCurrentWordDeletion(
      createSourceEditorState({ text: "target", readOnly: true }),
    ).status,
  ).toBe("none");
  expect(
    prepareCurrentWordDeletion(
      at("prefix  target", "source").update({ selection: { anchor: 7 } }).state,
    ).status,
  ).toBe("none");
});
it("word deletion forms an isolated undo and redo step", () => {
  const initial = at("prefix target suffix");
  let state = deleted(initial);
  const view = {
    get state() {
      return state;
    },
    dispatch(tr: Parameters<typeof state.update>[0]) {
      state = state.update(tr).state;
    },
  } as unknown as EditorView;
  expect(undo(view)).toBe(true);
  expect(state.doc.toString()).toBe(initial.doc.toString());
  expect(state.selection.eq(initial.selection)).toBe(true);
  expect(redo(view)).toBe(true);
  expect(state.doc.toString()).toBe("prefix  suffix");
});
for (const mode of ["source", "hybrid"] as const)
  it(`word deletion protects both composition and its ending handoff in ${mode}`, () => {
    let state = at("prefix target suffix", mode);
    state = state.update({ effects: typingStyleComposition.of(true) }).state;
    expect(prepareCurrentWordDeletion(state).status).toBe("none");
    state = state.update({ effects: typingStyleComposition.of(false) }).state;
    expect(state.field(typingStyleState).ending).toBe(true);
    expect(prepareCurrentWordDeletion(state).status).toBe("none");
  });
it("word deletion shortcut uses the platform primary modifier precisely", () => {
  const event = {
    key: "D",
    ctrlKey: true,
    metaKey: false,
    altKey: false,
    shiftKey: true,
  };
  expect(matchWordDeletionShortcut(event, "Win32")).toBe(true);
  expect(matchWordDeletionShortcut(event, "MacIntel")).toBe(false);
  expect(
    matchWordDeletionShortcut(
      { ...event, ctrlKey: false, metaKey: true },
      "MacIntel",
    ),
  ).toBe(true);
  for (const change of [
    { shiftKey: false },
    { altKey: true },
    { metaKey: true },
    { key: "e" },
  ])
    expect(matchWordDeletionShortcut({ ...event, ...change }, "Win32")).toBe(
      false,
    );
});
