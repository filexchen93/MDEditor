import { EditorSelection } from "@codemirror/state";
import { ensureSyntaxTree } from "@codemirror/language";
import { markdownLanguage } from "@codemirror/lang-markdown";
import { undo } from "@codemirror/commands";
import { createMarkdownProfile } from "@mdeditor/markdown";
import { describe, expect, it } from "vitest";
import { createSourceEditorState } from "./source-editor.js";
import { createMarkdownFormattingTransaction } from "./formatting.js";
import { protectedMathRanges } from "./editing-context.js";
import { getMarkdownFormattingContext } from "./formatting-context.js";

const padding = "普通中文正文 ".repeat(5000);

function selected(text: string, needle: string, backwards = false) {
  const at = text.lastIndexOf(needle);
  expect(at).toBeGreaterThanOrEqual(0);
  const state = createSourceEditorState({ text, mode: "hybrid" }).update({
    selection: EditorSelection.single(
      backwards ? at + needle.length : at,
      backwards ? at : at + needle.length,
    ),
  }).state;
  expect(ensureSyntaxTree(state, state.doc.length, Infinity)?.length).toBe(
    state.doc.length,
  );
  return state;
}

describe("formatting ordinary text in large dollar-bearing prose", () => {
  for (const tail of [
    "cost $5 目标",
    "公式 $x+1$ 目标",
    "转义 \\$x\\$ 与 `code $y$` 目标",
  ]) {
    for (const backwards of [false, true]) {
      it(`retains source, selection direction and undo for ${tail}, backwards=${backwards}`, () => {
        const text = padding + tail;
        const initial = selected(text, "目标", backwards);
        const at = text.lastIndexOf("目标");
        const after = initial.update(
          createMarkdownFormattingTransaction(initial, "bold"),
        ).state;
        expect(after.doc.toString()).toBe(text.slice(0, at) + "**目标**");
        expect(
          after.sliceDoc(after.selection.main.from, after.selection.main.to),
        ).toBe("目标");
        expect(after.selection.main.anchor > after.selection.main.head).toBe(
          backwards,
        );
        expect(
          ensureSyntaxTree(after, after.doc.length, Infinity)?.length,
        ).toBe(after.doc.length);
        expect(getMarkdownFormattingContext(after).active.bold).toBe(true);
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
    }
  }

  it.each(["> ", "- ", "> - [x] "])(
    "maps actual formula protection inside %s",
    (prefix) => {
      const text = prefix + padding + "$**x**$ 目标";
      const state = selected(text, "目标");
      const tree = ensureSyntaxTree(state, state.doc.length, Infinity)!;
      const from = text.indexOf("$**x**$");
      expect(protectedMathRanges(state, 0, text.length, tree)).toEqual([
        { from, to: from + 7 },
      ]);
      const after = state.update(
        createMarkdownFormattingTransaction(state, "italic"),
      ).state;
      expect(after.doc.toString()).toBe(
        text.slice(0, text.lastIndexOf("目标")) + "*目标*",
      );
      const formula = selected(text, "x");
      expect(
        formula.update(createMarkdownFormattingTransaction(formula, "bold"))
          .docChanged,
      ).toBe(false);
    },
  );

  it("formats a distant line without changing the intervening source or inline formula", () => {
    const text = "普通中文内容\n".repeat(7000) + "公式 $x+1$ 目标";
    const state = selected(text, "目标");
    const after = state.update(
      createMarkdownFormattingTransaction(state, "strikethrough"),
    ).state;
    expect(after.doc.toString()).toBe(text.slice(0, -2) + "~~目标~~");
  });

  it("protects the exact large inline formula and leaves following prose editable", () => {
    const formula = "$" + "x".repeat(40000) + "$";
    const text = formula + " 目标";
    const state = selected(text, "目标");
    expect(
      protectedMathRanges(
        state,
        0,
        text.length,
        ensureSyntaxTree(state, text.length, Infinity)!,
      ),
    ).toEqual([{ from: 0, to: formula.length }]);
    expect(
      state
        .update(createMarkdownFormattingTransaction(state, "bold"))
        .state.doc.toString(),
    ).toBe(formula + " **目标**");
    const inside = selected(text, "xxx");
    expect(
      inside.update(createMarkdownFormattingTransaction(inside, "italic"))
        .docChanged,
    ).toBe(false);
  });

  it("replaces a temporary partial-tree guard when a complete tree becomes available", () => {
    const formula = "$" + "x".repeat(40000) + "$";
    const text = formula + " 目标";
    const state = selected(text, "目标");
    const partial = markdownLanguage.parser.parse(text.slice(0, 35000));
    expect(protectedMathRanges(state, 1, 2, partial)).toEqual([
      { from: 0, to: 35000 },
    ]);
    const complete = ensureSyntaxTree(state, text.length, Infinity)!;
    expect(protectedMathRanges(state, 1, 2, complete)).toEqual([
      { from: 0, to: formula.length },
    ]);
  });

  it("honours the inline-math profile for a shared immutable document", () => {
    const text = padding + "$x$ 目标";
    const state = selected(text, "目标");
    const tree = ensureSyntaxTree(state, text.length, Infinity)!;
    expect(protectedMathRanges(state, 0, text.length, tree)).toHaveLength(1);
    const disabled = createSourceEditorState({
      text,
      markdownProfile: createMarkdownProfile({ inlineMath: false }),
    });
    expect(
      protectedMathRanges(
        disabled,
        0,
        text.length,
        ensureSyntaxTree(disabled, text.length, Infinity)!,
      ),
    ).toEqual([]);
  });
});
