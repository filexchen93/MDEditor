import { EditorSelection } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { prepareSentenceLineDeletion } from "./sentence-line-deletion.js";
import { createSourceEditorState } from "./source-editor.js";

function at(
  text: string,
  marker: string,
  mode: "source" | "hybrid" = "source",
) {
  return createSourceEditorState({ text, mode }).update({
    selection: EditorSelection.cursor(text.indexOf(marker)),
  }).state;
}

describe("delete current sentence or line", () => {
  it.each([
    ["第一句。第二句？！最后一句。", "第二", "第一句。最后一句。"],
    ["Alpha. Bravo. Charlie.", "Bravo", "Alpha. Charlie."],
    ["Alpha. Bravo.", "Bravo", "Alpha."],
    ["First. lowercase starts here. Final.", "lowercase", "First. Final."],
    ["First line\nrest of first. Second. End.", "rest", "Second. End."],
    ["Keep. Initially\nother details.\nNext.", "details", "Keep.\nNext."],
    ["> This is first.\n> This is last.", "last", "> This is first."],
    ["Version 3.14 matters. Next.", "14", "Next."],
    ["Dr. Wang writes. Next.", "Wang", "Next."],
    ["See the example, e.g. this one. Next.", "this", "Next."],
    ["The U.S. team writes. Next.", "team", "Next."],
    ["Use `a.b` safely. Next.", "a.b", "Next."],
    ["Check [site](file.md?x=1.2). Next.", "file", "Next."],
    ["Keep. [Remove this sentence.](notes.md) Next.", "Remove", "Keep. Next."],
    ["Compute $3.2+x$ here. Next.", "3.2", "Next."],
    ["Alpha. **Bravo.** Charlie.", "Bravo", "Alpha. Charlie."],
    ["Alpha. **Bravo.** Charlie.", "**Bravo", "Alpha. Charlie."],
    ["**Alpha. Bravo.** Charlie.", "Bravo", "**Alpha.** Charlie."],
    ["Alpha. **Bravo. Charlie.**", "Bravo", "Alpha. **Charlie.**"],
    [
      "> - Keep. Delete\n>   this sentence. Continue.\n> - Tail.",
      "this sentence",
      "> - Keep. Continue.\n> - Tail.",
    ],
    ["- [ ] First. Second.", "First", "- [ ] Second."],
    ["Before.\n\n- \n- After.", "- ", "Before.\n\n- After."],
    [
      "```js\none.\ntwo.\nthree.\n```\n\nAfter.",
      "two",
      "```js\none.\nthree.\n```\n\nAfter.",
    ],
    ["> ```js\n> one\n> two\n> ```", "two", "> ```js\n> one\n> ```"],
    ["```js\none\n```", "one", "```js\n\n```"],
    ["$$\nx+y\\\\\na+b\n$$", "a+b", "$$\nx+y\\\\\n$$"],
    ["$$x+y$$", "x+y", "$$\n\n$$"],
    [
      "| Name | Value |\n| --- | --- |\n| First | A |\n| Second | B |",
      "First",
      "| Name | Value |\n| --- | --- |\n| Second | B |",
    ],
  ])("removes the owner range in %s", (text, marker, expected) => {
    for (const mode of ["source", "hybrid"] as const) {
      const state = at(text, marker, mode);
      const plan = prepareSentenceLineDeletion(state);
      expect(plan.status, mode).toBe("ready");
      if (plan.status === "ready")
        expect(state.update(plan.transaction).newDoc.toString(), mode).toBe(
          expected,
        );
    }
  });

  it("removes only explicit text selections and still maps other carets", () => {
    const text = "Alpha one. Bravo two.";
    const state = at(text, "one").update({
      selection: EditorSelection.create(
        [EditorSelection.range(6, 9), EditorSelection.cursor(18)],
        1,
      ),
    }).state;
    const plan = prepareSentenceLineDeletion(state);
    expect(plan.status).toBe("ready");
    if (plan.status === "ready") {
      const changed = state.update(plan.transaction).state;
      expect(changed.doc.toString()).toBe("Alpha . Bravo two.");
      expect(changed.selection.main.head).toBe(15);
    }
  });

  it.each([
    ["", "> ```\n> \n> ```"],
    ["**One. Two** plain. Next.\n\n", "**One.** Next.\n\n> ```\n> \n> ```"],
  ])(
    "preserves the quoted fence when multiple carets remove every code line",
    (prefix, expected) => {
      const text = prefix + "> ```\n> alpha\n> bravo\n> ```";
      const markers = prefix ? ["Two", "alpha", "bravo"] : ["alpha", "bravo"];
      const state = createSourceEditorState({ text, mode: "source" }).update({
        selection: EditorSelection.create(
          markers.map((marker) => EditorSelection.cursor(text.indexOf(marker))),
        ),
      }).state;
      const plan = prepareSentenceLineDeletion(state);
      expect(plan.status).toBe("ready");
      if (plan.status === "ready")
        expect(state.update(plan.transaction).newDoc.toString()).toBe(expected);
    },
  );

  it("keeps protected fence and table header lines", () => {
    for (const [text, marker] of [
      ["```js\nbody\n```", "js"],
      ["| Name | Value |\n| --- | --- |\n| First | A |", "Name"],
      ["$$\none\ntwo\n$$", "$$"],
      ["A paragraph.\n\nAnother paragraph.", "\nAnother"],
    ])
      expect(prepareSentenceLineDeletion(at(text!, marker!)).status).toBe(
        "none",
      );
  });

  it("does not edit a read-only sentence", () => {
    const state = createSourceEditorState({
      text: "First. Second.",
      readOnly: true,
    });
    expect(prepareSentenceLineDeletion(state).status).toBe("none");
  });
});
