import { describe, expect, it } from "vitest";
import { createMarkdownProfile } from "@mdeditor/markdown";
import {
  createFormulaEdit,
  prepareFormulaEdit,
  readFormulaSource,
} from "./formula-editing.js";
import { getMarkdownFormattingContext } from "./formatting-context.js";
import { createSourceEditorState } from "./source-editor.js";

function stateAt(
  text: string,
  marker: string,
  separator: "\n" | "\r\n" = "\n",
) {
  const state = createSourceEditorState({
    text: text.replaceAll("\n", separator),
    lineSeparator: separator,
  });
  return state.update({ selection: { anchor: text.indexOf(marker) } }).state;
}

describe("formula source edits", () => {
  it.each([
    ["前文 $x+1$ 后文", "前文 $x^2$ 后文", "x^2", false],
    ["# 标题 $x+1$", "# 标题 $x^2$", "x^2", false],
    [
      "| 数 | 值 |\n| --- | --- |\n| $x+1$ | 保留 |",
      "| 数 | 值 |\n| --- | --- |\n| $x^2$ | 保留 |",
      "x^2",
      false,
    ],
    ["   $$  x+1  $$  \n\n后文", "   $$  x^2  $$  \n\n后文", "x^2", true],
    [
      "前文\n\n$$\nx+1\n$$\n\n后文",
      "前文\n\n$$\nx^2\n+y\n$$\n\n后文",
      "x^2\n+y",
      true,
    ],
    [
      "> - [ ] $$\n>   x+1\n>   $$\n>\n> - 同级",
      "> - [ ] $$\n>   x^2\n>   +y\n>   $$\n>\n> - 同级",
      "x^2\n+y",
      true,
    ],
    [
      "> - 之前\n>\n>   ~~~~LaTeX\n>   x+1\n>   ~~~~\n>\n> - 之后",
      "> - 之前\n>\n>   ~~~~LaTeX\n>   x^2\n>   +y\n>   ~~~~\n>\n> - 之后",
      "x^2\n+y",
      true,
    ],
    ["$$ x+1 $$\n\n后文", "$$\nx^2\n+y\n$$\n\n后文", "x^2\n+y", true],
  ] as const)(
    "preserves the formula and surrounding Markdown in %s",
    (original, expected, after, displayMode) => {
      for (const separator of ["\n", "\r\n"] as const) {
        const state = stateAt(original, "x+1", separator);
        expect(getMarkdownFormattingContext(state).formula).toBe(true);
        const target = prepareFormulaEdit(state)!;
        expect(target).toEqual({ source: "x+1", displayMode });
        const transaction = createFormulaEdit(state, target, after);
        expect(transaction).not.toBeNull();
        expect(state.update(transaction!).state.sliceDoc()).toBe(
          expected.replaceAll("\n", separator),
        );
      }
    },
  );

  it("refuses an early delimiter, stale document, and formula-like code", () => {
    const state = stateAt("前文\n\n$$\nx+1\n$$\n\n后文", "x+1");
    const target = prepareFormulaEdit(state)!;
    expect(createFormulaEdit(state, target, "x\n$$\ny")).toBeNull();
    expect(
      createFormulaEdit(
        state.update({ changes: { from: 0, insert: "新" } }).state,
        target,
        "x+2",
      ),
    ).toBeNull();
    const inline = stateAt("前文 $x+1$ 后文", "x+1");
    expect(
      createFormulaEdit(inline, prepareFormulaEdit(inline)!, "x$y"),
    ).toBeNull();
    expect(prepareFormulaEdit(stateAt("代码 `$x+1$`", "x+1"))).toBeNull();
    expect(prepareFormulaEdit(stateAt("~~~txt\n$x+1$\n~~~", "x+1"))).toBeNull();
  });

  it("keeps an unchanged draft lossless and respects disabled math features", () => {
    const state = stateAt("前文 $x+1$ 后文", "x+1");
    const target = prepareFormulaEdit(state)!;
    expect(
      state.update(createFormulaEdit(state, target, target.source)!).docChanged,
    ).toBe(false);
    const disabled = createSourceEditorState({
      text: state.sliceDoc(),
      markdownProfile: createMarkdownProfile({ inlineMath: false }),
    }).update({ selection: state.selection }).state;
    expect(prepareFormulaEdit(disabled)).toBeNull();
  });

  it("reads a formula in a read-only document and honors selection boundaries", () => {
    const text = "> $$\n> x+1\n> $$\n\n后文";
    const start = text.indexOf("x+1");
    const base = createSourceEditorState({ text, readOnly: true });
    const state = base.update({
      selection: { anchor: start + 3, head: start },
    }).state;
    expect(readFormulaSource(state)).toEqual({
      source: "x+1",
      displayMode: true,
    });
    expect(getMarkdownFormattingContext(state)).toMatchObject({
      formula: false,
      formulaCopy: true,
    });
    expect(prepareFormulaEdit(state)).toBeNull();
    expect(
      readFormulaSource(
        base.update({ selection: { anchor: start, head: text.length } }).state,
      ),
    ).toBeNull();
  });
});
