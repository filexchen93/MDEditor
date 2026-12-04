import { EditorSelection } from "@codemirror/state";
import { createMarkdownProfile } from "@mdeditor/markdown";
import { expect, it } from "vitest";
import { createSourceEditorState } from "./source-editor.js";
import { collectProgressiveDecorations } from "./progressive-rendering.js";
import { protectedMathRanges } from "./editing-context.js";
import { getMarkdownFormattingContext } from "./formatting-context.js";
import { formatSelectedTextStyle } from "./inline-formatting.js";
import { isLiteralBlockCaret } from "./structural-selection.js";
import { readContainerSource } from "./container-source.js";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";

const containers = [
  ["> ", "> "],
  ["> > ", "> > "],
  ["- ", "  "],
  ["- > ", "  > "],
  ["> 3. ", ">    "],
  ["- - ", "    "],
  ["> - [x] ", ">   "],
] as const;
function fixture(
  prefix: string,
  continuation: string,
  opening: string,
  body: string,
  closing: string,
) {
  return `${prefix}before\n${continuation.trimEnd()}\n${continuation}${opening}\n${body
    .split("\n")
    .map((line) => continuation + line)
    .join(
      "\n",
    )}\n${continuation}${closing}\n${continuation.trimEnd()}\n${continuation}after\n\nEnd`;
}
for (const [prefix, continuation] of containers) {
  for (const language of ["mermaid", "latex"])
    it(`uses the ensured tree for offscreen ${language} activation in ${prefix}`, () => {
      const body =
        language === "mermaid"
          ? "graph TD\n  A[开始] --> B[结束]"
          : "  x^2\n\t+ y^2";
      const text =
        "前言 alpha\n\n".repeat(400) +
        fixture(prefix, continuation, "```" + language, body, "```");
      const state = createSourceEditorState({ text, mode: "hybrid" });
      const cached = syntaxTree(state);
      const opening = text.indexOf("```");
      expect(cached.length).toBeLessThan(opening);
      // Prepare a completed parse context while the immutable state still caches
      // its initial tree. This fixture does not depend on machine timing.
      const completed = ensureSyntaxTree(state, state.doc.length, Infinity);
      expect(completed?.length).toBe(state.doc.length);
      expect(syntaxTree(state)).toBe(cached);
      expect(completed).not.toBe(cached);
      const specs = collectProgressiveDecorations(state).filter(
        (spec) => spec.kind === "complex-block",
      );
      expect(specs).toHaveLength(1);
      expect(specs[0]!.complex?.source).toBe(body);
      expect(specs[0]!.editableFrom).toBe(text.indexOf(body.split("\n")[0]!));
      expect(state.doc.toString()).toBe(text);
      expect(state.selection.main.from).toBe(0);
    });
  for (const language of ["mermaid", "katex", "latex"])
    it(`reads all ${language} body fragments and source offsets in ${prefix}`, () => {
      const body =
        language === "mermaid"
          ? "graph TD\n  A[开始] --> B[结束]\n\n  B --> C[完成]"
          : "  x^2\n\t+ y^2\n\n  = z^2";
      const text = fixture(prefix, continuation, "```" + language, body, "```");
      const state = createSourceEditorState({ text, mode: "hybrid" });
      const specs = collectProgressiveDecorations(state).filter(
        (spec) => spec.kind === "complex-block",
      );
      expect(specs).toHaveLength(1);
      expect(specs[0]!.complex).toEqual({
        kind: language === "mermaid" ? "mermaid" : "katex",
        source: body,
        markdown: text.slice(text.indexOf("```"), text.lastIndexOf("```") + 3),
      });
      expect(specs[0]!.editableFrom).toBe(text.indexOf(body.split("\n")[0]!));
      expect(state.doc.toString()).toBe(text);
    });
  it(`previews a nested dollar formula and protects its styled-looking content in ${prefix}`, () => {
    const body = "  **x** + y^2\n\\frac{1}{2}",
      text = fixture(prefix, continuation, "$$", body, "$$");
    const from = text.indexOf("$$"),
      to = text.lastIndexOf("$$") + 2;
    const state = createSourceEditorState({ text, mode: "hybrid" }).update({
      selection: EditorSelection.range(
        text.indexOf("**x**") + 2,
        text.indexOf("**x**") + 3,
      ),
    }).state;
    const specs = collectProgressiveDecorations(state).filter(
      (spec) => spec.kind === "complex-block",
    );
    expect(specs).toHaveLength(1);
    expect(specs[0]!.complex).toEqual({
      kind: "katex",
      source: body,
      markdown: text.slice(from, to),
    });
    expect(specs[0]!.editableFrom).toBe(text.indexOf(body.split("\n")[0]!));
    expect(
      protectedMathRanges(
        state,
        state.selection.main.from,
        state.selection.main.to,
      ),
    ).toEqual([{ from, to }]);
    expect(getMarkdownFormattingContext(state).active.bold).toBe(false);
    expect(
      state.update(formatSelectedTextStyle(state, "bold") ?? {}).docChanged,
    ).toBe(false);
    expect(state.doc.toString()).toBe(text);
  });
  it(`honours disabled formula and diagram features in ${prefix}`, () => {
    const profile = createMarkdownProfile({
      blockMath: false,
      inlineMath: false,
      mermaid: false,
    });
    const text =
      fixture(prefix, continuation, "```mermaid", "graph TD\nA --> B", "```") +
      "\n\n" +
      fixture(prefix, continuation, "```math", "x^2", "```");
    const state = createSourceEditorState({
      text,
      mode: "hybrid",
      markdownProfile: profile,
    });
    expect(
      collectProgressiveDecorations(state, 0, state.doc.length, profile).filter(
        (spec) => spec.kind === "complex-block",
      ),
    ).toEqual([]);
    expect(protectedMathRanges(state, 0, state.doc.length)).toEqual([]);
  });
}
it.each([
  ["- [x] ", "  "],
  ["> - [x] ", ">   "],
  ["- > - [x] ", "  >   "],
])(
  "keeps a formula at the beginning of task content editable in %s",
  (prefix, continuation) => {
    const text = `${prefix}$$\n${continuation}x + y\n${continuation}$$\n\nEnd`;
    const state = createSourceEditorState({ text, mode: "hybrid" });
    const from = text.indexOf("$$"),
      to = text.lastIndexOf("$$") + 2;
    const spec = collectProgressiveDecorations(state).find(
      (spec) => spec.kind === "complex-block",
    );
    expect(spec?.complex).toEqual({
      kind: "katex",
      source: "x + y",
      markdown: text.slice(from, to),
    });
    expect(spec?.editableFrom).toBe(text.indexOf("x + y"));
    expect(isLiteralBlockCaret(state, text.indexOf("x + y"))).toBe(true);
    expect(protectedMathRanges(state, 0, text.length)).toEqual([{ from, to }]);
  },
);
it("maps normalized offsets without trimming literal spaces, tabs or quote characters", () => {
  const text =
    "- > before\n  >\n  > ```math\n  >  x\n  > \t> literal\n  > ```\n\nEnd";
  const state = createSourceEditorState({ text });
  const from = text.indexOf("```"),
    to = text.lastIndexOf("```") + 3;
  const local = readContainerSource(state, syntaxTree(state), from, to);
  expect(local.source).toBe("```math\n x\n\t> literal\n```");
  for (const [id, row] of local.rows.entries()) {
    for (let offset = 0; offset <= row.text.length; offset++)
      expect(local.position(row.offset + offset)).toBe(row.from + offset);
    if (id + 1 < local.rows.length)
      expect(local.position(row.offset + row.text.length + 1)).toBe(
        local.rows[id + 1]!.from,
      );
  }
  expect(state.doc.toString()).toBe(text);
});
