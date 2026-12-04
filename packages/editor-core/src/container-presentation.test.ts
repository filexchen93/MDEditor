import { ensureSyntaxTree } from "@codemirror/language";
import { describe, expect, it } from "vitest";
import { collectContainerLines } from "./container-presentation.js";
import { createSourceEditorState } from "./source-editor.js";

function collect(text: string, from = 0, to = text.length) {
  const state = createSourceEditorState({ text, mode: "hybrid" });
  const tree = ensureSyntaxTree(state, state.doc.length, 100)!;
  const lines = collectContainerLines(state, tree, from, to);
  expect(state.doc.toString()).toBe(text);
  return { state, lines };
}
describe("container presentation and literal prefix boundaries", () => {
  it("retains both quote levels on lazy, blank and explicitly marked lines", () => {
    const text = "> intro\nlazy\n> > inner\n> >\n> > tail\n\nEnd";
    const { state, lines } = collect(text);
    expect(lines.map((line) => line.quoteOffsets.length)).toEqual([
      1, 1, 2, 2, 2,
    ]);
    expect(lines[1]!.prefixTo).toBe(state.doc.line(2).from);
    expect(lines[2]!.quoteOffsets).toEqual([0, 1.1]);
    expect(
      state.doc.sliceString(lines[2]!.prefixTo, state.doc.line(3).to),
    ).toBe("inner");
    expect(lines[3]!.prefixTo).toBe(state.doc.line(4).to);
    expect(lines.every((line) => line.listDepth === 0)).toBe(true);
  });

  it("keeps interleaved containers on code while preserving body spaces, tabs and literal quotes", () => {
    const text =
      '- > intro\n  >\n  > ```js\n  >   const x = "> not a quote";\n  > \tend\n  > ```\n  >\n  > after\n\nEnd';
    const { state, lines } = collect(text);
    expect(lines).toHaveLength(8);
    expect(
      lines.every((line) => line.listDepth === 1 && line.quoteOffsets[0] === 2),
    ).toBe(true);
    expect(lines.every((line) => line.indent === 3.1)).toBe(true);
    expect(
      state.doc.sliceString(lines[3]!.prefixTo, state.doc.line(4).to),
    ).toBe('  const x = "> not a quote";');
    expect(
      state.doc.sliceString(lines[4]!.prefixTo, state.doc.line(5).to),
    ).toBe("\tend");
    expect(
      lines.flatMap((line) => line.markers).map((mark) => mark.label),
    ).toEqual(["•"]);
  });

  it("uses parsed sibling numbering widths for the same item's heading, table and continuation", () => {
    const text =
      "> 9. before\n>\n>    | H |\n>    | --- |\n>    | A |\n>\n>    after\n> 10. next\n\nEnd";
    const { state, lines } = collect(text);
    expect(lines.every((line) => line.listDepth === 1)).toBe(true);
    expect(lines.every((line) => Math.abs(line.indent - 3.5) < 0.001)).toBe(
      true,
    );
    expect(
      lines.flatMap((line) => line.markers).map((mark) => mark.label),
    ).toEqual(["9.", "10."]);
    expect(
      state.doc.sliceString(lines[2]!.prefixTo, state.doc.line(3).to),
    ).toBe("| H |");
    expect(
      state.doc.sliceString(lines[6]!.prefixTo, state.doc.line(7).to),
    ).toBe("after");
  });

  it("aligns task text, following paragraphs and raw blocks beyond its checkbox", () => {
    const text =
      "- [x] before\n\n  | H |\n  | --- |\n  | A |\n\n  after\n\nEnd";
    const { state, lines } = collect(text);
    expect(lines.every((line) => line.indent === 3.35)).toBe(true);
    const tasks = lines
      .flatMap((line) => line.markers)
      .filter((marker) => marker.task);
    expect(tasks).toHaveLength(1);
    expect(tasks[0]!.source).toBe("[x]");
    expect(tasks[0]!.offset).toBe(2);
    expect(
      state.doc.sliceString(lines[0]!.prefixTo, state.doc.line(1).to),
    ).toBe("before");
    expect(
      state.doc.sliceString(lines[6]!.prefixTo, state.doc.line(7).to),
    ).toBe("after");
  });

  it("preserves line context when the visible range begins inside a code body", () => {
    const text =
      "> - > before\n>   >\n>   > ```text\n>   > body\n>   > ```\n\nEnd";
    const full = collect(text);
    const from = text.indexOf("body") + 2;
    const partial = collect(text, from, text.indexOf("body") + 4);
    expect(partial.lines).toHaveLength(1);
    expect(partial.lines[0]).toEqual(full.lines[3]);
    expect(partial.lines[0]!.quoteOffsets).toEqual([0, 3.1]);
  });

  it("does not classify literal nested-looking Markdown in a root code block as containers", () => {
    const text = "```text\n> > fake quote\n- [x] fake task\n```\n\nEnd";
    expect(collect(text).lines).toEqual([]);
  });
});
