import { expect, it } from "vitest";
import { EditorSelection, type Transaction } from "@codemirror/state";
import { undo, redo } from "@codemirror/commands";
import { createSourceEditorState } from "./source-editor.js";
import { createMarkdownFormattingTransaction } from "./formatting.js";
import { getMarkdownFormattingContext } from "./formatting-context.js";

function apply(
  text: string,
  command: "paragraph" | "heading1" | "heading2" | "heading3",
  from = 0,
  to = from,
) {
  const start = createSourceEditorState({ text }).update({
    selection: EditorSelection.single(from, to),
  }).state;
  return {
    start,
    next: start.update(createMarkdownFormattingTransaction(start, command))
      .state,
  };
}
it.each([
  ["> ## 标题", "heading1", "> # 标题"],
  ["- ## 标题", "heading1", "- # 标题"],
  ["> - ## 标题", "paragraph", "> - 标题"],
  ["  ##\t**标题🙂** ###  ", "paragraph", "  **标题🙂**  "],
  ["标题\n---", "heading1", "标题\n==="],
  ["标题\n---", "paragraph", "标题"],
  ["标题\n---", "heading2", "标题"],
  ["标题\n---", "heading3", "### 标题"],
  ["> 标题\n> ---", "heading3", "> ### 标题"],
  ["前行\n后行\n---", "heading1", "前行\n后行\n==="],
  ["前行\n后行\n---", "paragraph", "前行\n后行"],
  ["前行\n后行\n---", "heading3", "### 前行 后行"],
  ["前行  \n后行\n---", "heading3", "### 前行<br>后行"],
  ["前行\\\n后行\n---", "heading3", "### 前行<br>后行"],
  ["> 前行\n> 后行\n> ---", "heading3", "> ### 前行 后行"],
] as const)("formats parsed heading %j with %s", (text, command, expected) => {
  const { start, next } = apply(text, command);
  expect(next.doc.toString()).toBe(expected);
  let state = next;
  const target = {
    get state() {
      return state;
    },
    dispatch(transaction: Transaction) {
      state = transaction.state;
    },
  };
  expect(undo(target)).toBe(true);
  expect(state.doc.toString()).toBe(text);
  expect(state.selection.eq(start.selection)).toBe(true);
  expect(redo(target)).toBe(true);
  expect(state.doc.toString()).toBe(expected);
});

it.each([
  "```md\n## literal\n```",
  "    ## literal",
  "<div>\n## literal\n</div>",
  "| H |\n| --- |\n| A |",
  "- [ ] 正文",
  "---\ntitle: keep\n---\n",
  "$$\nx+y\n$$",
  "[toc]",
  "[^a]: 脚注正文",
])("keeps non-heading structure %j intact", (text) => {
  expect(apply(text, "heading1", 0, text.length).next.doc.toString()).toBe(
    text,
  );
});

it("deduplicates heading targets, keeps both carets and restores the original main range", () => {
  const start = createSourceEditorState({ text: "> ## ABCD" }).update({
    selection: EditorSelection.create(
      [EditorSelection.cursor(5), EditorSelection.cursor(8)],
      1,
    ),
  }).state;
  const next = start.update(
    createMarkdownFormattingTransaction(start, "heading1"),
  ).state;
  expect(next.doc.toString()).toBe("> # ABCD");
  expect(next.selection.ranges.map((r) => r.head)).toEqual([4, 7]);
  expect(next.selection.mainIndex).toBe(1);
});

it("applies mixed headings once and only toggles when every editable target already matches", () => {
  const text = "> ## A\n> # B\n\n- C";
  const { next } = apply(text, "heading2", 0, text.length);
  expect(next.doc.toString()).toBe("> ## A\n> ## B\n\n- ## C");
  expect(
    next
      .update(createMarkdownFormattingTransaction(next, "heading2"))
      .newDoc.toString(),
  ).toBe("> A\n> B\n\n- C");
});

it("retains a backwards selection and excludes a following line-start endpoint", () => {
  const text = "> ## ABC\n> keep";
  const { next } = apply(text, "heading1", 9, 5);
  expect(next.doc.toString()).toBe("> # ABC\n> keep");
  expect(next.selection.main.anchor).toBeGreaterThan(next.selection.main.head);
  expect(next.sliceDoc(next.selection.main.from, next.selection.main.to)).toBe(
    "ABC\n",
  );
});

it.each([
  ["> first\nsecond", 8, "> first\n> ## second"],
  ["- first\nsecond", 8, "- first\n  ## second"],
])("keeps lazy continuation ownership in %j", (text, at, expected) => {
  expect(apply(text, "heading2", at).next.doc.toString()).toBe(expected);
});

it("normalizes a tab-separated heading prefix when setting a new level", () => {
  const next = apply("> ##\t**标题🙂** ###  ", "heading1").next;
  expect(next.doc.toString()).toBe("> # **标题🙂** ###  ");
  expect(getMarkdownFormattingContext(next).heading).toBe(1);
});

it("keeps inline math as heading content and refuses edits in read-only state", () => {
  expect(apply("$x$ 标题", "heading1").next.doc.toString()).toBe("# $x$ 标题");
  const start = createSourceEditorState({ text: "> ## 标题", readOnly: true });
  expect(
    start
      .update(createMarkdownFormattingTransaction(start, "paragraph"))
      .newDoc.toString(),
  ).toBe("> ## 标题");
});
