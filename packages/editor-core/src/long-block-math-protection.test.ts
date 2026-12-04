import { ensureSyntaxTree } from "@codemirror/language";
import { undo } from "@codemirror/commands";
import { describe, expect, it } from "vitest";
import { createSourceEditorState } from "./source-editor.js";
import { createMarkdownFormattingTransaction } from "./formatting.js";
import { prepareFinishMathBlock } from "./math-block-editing.js";

function fixture(size: number, first = "", continuation = "") {
  return (
    first +
    "$$\n" +
    ["x".repeat(size) + " TARGET", "", "**AFTER**", "$$"]
      .map((line) => continuation + line)
      .join("\n") +
    "\n\nOUTSIDE"
  );
}
function selected(text: string, needle: string) {
  const at = text.indexOf(needle);
  expect(at).toBeGreaterThanOrEqual(0);
  const state = createSourceEditorState({ text, mode: "hybrid" }).update({
    selection: { anchor: at, head: at + needle.length },
  }).state;
  expect(ensureSyntaxTree(state, state.doc.length, Infinity)?.length).toBe(
    state.doc.length,
  );
  return state;
}
describe("complete long block formulas retain literal source through text-style commands", () => {
  for (const [name, first, continuation] of [
    ["root", "", ""],
    ["quote", "> ", "> "],
    ["list", "- ", "  "],
    ["quoted task", "> - [x] ", ">   "],
  ] as const) {
    for (const needle of ["TARGET", "AFTER"]) {
      it(`${name} protects ${needle} on both sides of a blank formula line`, () => {
        const text = fixture(33000, first, continuation);
        const state = selected(text, needle);
        const after = state.update(
          createMarkdownFormattingTransaction(state, "bold"),
        );
        expect(after.newDoc.toString()).toBe(text);
        expect(after.docChanged).toBe(false);
        expect(
          after.state.sliceDoc(
            after.state.selection.main.from,
            after.state.selection.main.to,
          ),
        ).toBe(needle);
      });
    }
  }
  for (const needle of ["TARGET", "AFTER"]) {
    it(`retains the established short-block control for ${needle}`, () => {
      const text = fixture(1000),
        state = selected(text, needle);
      expect(
        state
          .update(createMarkdownFormattingTransaction(state, "bold"))
          .newDoc.toString(),
      ).toBe(text);
    });
  }
  it("formats ordinary prose after the closing fence and restores all source in one undo", () => {
    const text = fixture(33000),
      state = selected(text, "OUTSIDE");
    const after = state.update(
      createMarkdownFormattingTransaction(state, "bold"),
    ).state;
    expect(after.doc.toString()).toBe(text.slice(0, -7) + "**OUTSIDE**");
    let restored = after;
    expect(
      undo({
        state: after,
        dispatch: (transaction) => {
          restored = transaction.state;
        },
      }),
    ).toBe(true);
    expect(restored.doc.toString()).toBe(text);
  });
  it("protects Markdown-looking container syntax inside a root formula", () => {
    const text =
      "$$\n" + "x".repeat(33000) + "\n\n> **INNER**\n\n$$\n\nOUTSIDE";
    const state = selected(text, "INNER");
    expect(
      state
        .update(createMarkdownFormattingTransaction(state, "bold"))
        .newDoc.toString(),
    ).toBe(text);
  });
  for (const [first, continuation] of [
    ["", ""],
    ["> - [x] ", ">   "],
  ]) {
    it(`finishes a long ${first ? "nested" : "root"} formula at immediately following prose`, () => {
      const text = fixture(33000, first, continuation).replace(
        "\n\nOUTSIDE",
        "\nOUTSIDE",
      );
      const at = text.indexOf("AFTER");
      const state = createSourceEditorState({ text, mode: "hybrid" }).update({
        selection: { anchor: at },
      }).state;
      const plan = prepareFinishMathBlock(state);
      expect(plan).not.toBeNull();
      const after = state.update(plan!);
      expect(after.docChanged).toBe(false);
      expect(after.newSelection.main.head).toBe(text.indexOf("OUTSIDE"));
    });
  }
  for (const text of [
    "- item\n  $$\n  x\n\nOUTSIDE\n$$",
    "- ```text\n  $$\n  x\n  $$\n  ```\n\nOUTSIDE",
    "`code\n$$\nx\n$$\nend`\n\nOUTSIDE",
    "<div>\n$$\nx\n$$\n</div>\n\nOUTSIDE",
    "$$\n" + "x".repeat(33000) + "\n\nOUTSIDE",
  ]) {
    it(`does not extend a formula through unrelated prose: ${text.slice(0, 15)}`, () => {
      const state = selected(text, "OUTSIDE");
      expect(
        state
          .update(createMarkdownFormattingTransaction(state, "bold"))
          .newDoc.toString(),
      ).toBe(text.replace("OUTSIDE", "**OUTSIDE**"));
    });
  }
  it("recomputes protection when a closing fence is removed and restored", () => {
    const text = fixture(33000);
    let state = selected(text, "AFTER");
    const closing = text.lastIndexOf("$$");
    state = state.update({
      changes: { from: closing, to: closing + 2, insert: "END" },
    }).state;
    expect(ensureSyntaxTree(state, state.doc.length, Infinity)?.length).toBe(
      state.doc.length,
    );
    expect(
      state.update(createMarkdownFormattingTransaction(state, "bold"))
        .docChanged,
    ).toBe(true);
    state = state.update({
      changes: { from: closing, to: closing + 3, insert: "$$" },
    }).state;
    expect(ensureSyntaxTree(state, state.doc.length, Infinity)?.length).toBe(
      state.doc.length,
    );
    expect(
      state.update(createMarkdownFormattingTransaction(state, "bold"))
        .docChanged,
    ).toBe(false);
    expect(state.doc.toString()).toBe(text);
  });
});
