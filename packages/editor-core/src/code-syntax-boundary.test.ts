import { ensureSyntaxTree } from "@codemirror/language";
import { EditorSelection } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { createSourceEditorState } from "./source-editor.js";
import { literalBlockAt } from "./literal-block.js";
import { markdownImageAtPosition } from "./image-editing.js";
import { markdownLinkAtPosition } from "./link-editing.js";
import { findTablePosition } from "./table.js";
import { prepareMarkdownFootnote } from "./footnote-editing.js";
import { getMarkdownFormattingContext } from "./formatting-context.js";
import { getListIndentAvailability } from "./list-indent.js";

const body = [
  "# 代码标题",
  "",
  "![图](old.png)",
  "",
  "[链接](chapter.md)",
  "",
  "| 甲 | 乙 |",
  "| --- | --- |",
  "| 一 | 二 |",
  "",
  "$$ABCD$$",
  "",
  "- 内层列表",
  "  - 子项",
  "",
  "**粗体**",
  "",
  "[^来源]: 字面脚注",
];
const layouts = [
  { name: "root", first: "", rest: "" },
  { name: "quote", first: "> ", rest: "> " },
  { name: "list", first: "- ", rest: "  " },
  { name: "quote-list", first: "> - ", rest: ">   " },
];
function stateFor(
  language: string,
  layout: (typeof layouts)[number],
  needle: string,
) {
  const text = `${layout.first}\x60\x60\x60\x60${language}\n${body.map((line) => layout.rest + line).join("\n")}\n${layout.rest}\x60\x60\x60\x60\n\n外部正文`;
  const position = text.indexOf(needle) + 1;
  const state = createSourceEditorState({ text, mode: "hybrid" }).update({
    selection: EditorSelection.cursor(position),
  }).state;
  expect(ensureSyntaxTree(state, state.doc.length, 1000)).not.toBeNull();
  return state;
}

describe("code grammars preserve the outer Markdown editing boundary", () => {
  for (const language of ["markdown", "md"])
    for (const layout of layouts)
      for (const needle of ["图", "链接", "甲", "BC", "标题", "子项", "粗体"])
        it(`${language} ${layout.name} keeps ${needle} literal with the same outer context as plain code`, () => {
          const state = stateFor(language, layout, needle);
          const plain = stateFor("text", layout, needle);
          const at = state.selection.main.head;
          expect(markdownImageAtPosition(state, at)).toBeNull();
          expect(markdownLinkAtPosition(state, at)).toBeNull();
          expect(findTablePosition(state)).toBeNull();
          expect(literalBlockAt(state, at)?.node.name).toBe("FencedCode");
          expect(literalBlockAt(state, at)?.singleLineMath).not.toBe(true);
          expect(prepareMarkdownFootnote(state)).toBeNull();
          expect(getMarkdownFormattingContext(state)).toEqual(
            getMarkdownFormattingContext(plain),
          );
          expect(getListIndentAvailability(state)).toEqual(
            getListIndentAvailability(plain),
          );
        });
});
