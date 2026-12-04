import { EditorSelection } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { createSourceEditorState } from "./source-editor.js";
import { prepareStyleScopeDeletion } from "./style-scope-deletion.js";

function removeStyle(text: string, needle: string, expected: string) {
  const at = text.indexOf(needle);
  const state = createSourceEditorState({ text, mode: "source" }).update({
    selection: EditorSelection.cursor(at),
  }).state;
  const plan = prepareStyleScopeDeletion(state);
  expect(plan.status).toBe("ready");
  if (plan.status !== "ready") throw new Error("Expected a styled scope");
  const result = state.update(plan.transaction).state;
  expect(result.doc.toString()).toBe(expected);
  return result;
}

describe("delete enclosing inline syntax", () => {
  it.each([
    ["before **粗体🙂** after", "粗体", "before  after"],
    [
      "before *outer **inner** tail* after",
      "inner",
      "before *outer  tail* after",
    ],
    ["before ***inner*** after", "inner", "before  after"],
    ["before [**label**](local.md) after", "label", "before  after"],
    ["before [label](local.md) after", "local", "before  after"],
    ["before [label]() after", "label", "before  after"],
    [
      "before [label][ref] after\n\n[ref]: target.md",
      "label",
      "before  after\n\n[ref]: target.md",
    ],
    [
      "before ![photo][pic] after\n\n[pic]: target.png",
      "photo",
      "before  after\n\n[pic]: target.png",
    ],
    ["before [**inner**] after", "inner", "before [] after"],
    ["before `literal*` after", "literal", "before  after"],
    ["before ~~remove~~ after", "remove", "before  after"],
    ["before ![picture](img.png) after", "picture", "before  after"],
    ["> *one\n> two* tail", "two", ">  tail"],
    ["**left**`remove`**right**", "remove", "**left**<!---->**right**"],
  ])("deletes the intended scope in %s", (text, needle, expected) => {
    removeStyle(text, needle, expected);
  });

  it("preserves an unsupported selection while coalescing overlapping styled scopes", () => {
    const text = "keep *left **inner** right* tail";
    const state = createSourceEditorState({ text, mode: "source" }).update({
      selection: EditorSelection.create(
        [
          EditorSelection.range(0, 4),
          EditorSelection.cursor(text.indexOf("left")),
          EditorSelection.cursor(text.indexOf("inner")),
        ],
        2,
      ),
    }).state;
    const plan = prepareStyleScopeDeletion(state);
    expect(plan.status).toBe("ready");
    if (plan.status !== "ready") throw new Error("Expected a styled scope");
    const result = state.update(plan.transaction).state;
    expect(result.doc.toString()).toBe("keep  tail");
    expect(result.selection.ranges.map(({ from, to }) => [from, to])).toEqual([
      [0, 4],
      [5, 5],
    ]);
    expect(result.selection.main.head).toBe(5);
  });

  it("leaves plain text, a selection that crosses a style, and read-only text alone", () => {
    const text = "before **styled** after";
    const base = createSourceEditorState({ text, mode: "hybrid" });
    for (const selection of [
      EditorSelection.cursor(1),
      EditorSelection.cursor(text.indexOf(" after")),
      EditorSelection.range(5, 12),
    ]) {
      expect(
        prepareStyleScopeDeletion(base.update({ selection }).state).status,
      ).toBe("none");
    }
    const locked = createSourceEditorState({
      text,
      mode: "hybrid",
      readOnly: true,
    }).update({ selection: EditorSelection.cursor(12) }).state;
    expect(prepareStyleScopeDeletion(locked).status).toBe("none");
  });

  it.each([
    "before [literal] after",
    "before [literal][missing] after",
    "before ![literal][missing] after",
    "before [^literal] after\n\n[^literal]: footnote",
  ])("keeps bracketed text outside the deletion command in %s", (text) => {
    const state = createSourceEditorState({ text, mode: "source" }).update({
      selection: EditorSelection.cursor(text.indexOf("literal")),
    }).state;
    expect(prepareStyleScopeDeletion(state).status).toBe("none");
  });
});
