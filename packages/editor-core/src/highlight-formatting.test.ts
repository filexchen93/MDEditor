import { EditorSelection } from "@codemirror/state";
import { createMarkdownMarkedExtension } from "@mdeditor/markdown";
import { Marked } from "marked";
import { expect, it } from "vitest";
import { createMarkdownFormattingTransaction } from "./formatting.js";
import { getMarkdownFormattingContext } from "./formatting-context.js";
import { collectProgressiveDecorations } from "./progressive-rendering.js";
import { renderSelectionClipboardFragment } from "./selection-clipboard.js";
import { createSourceEditorState } from "./source-editor.js";

const selected = (text: string, anchor = 0, head = text.length) =>
  createSourceEditorState({ text }).update({
    selection: EditorSelection.single(anchor, head),
  }).state;
const render = (source: string) =>
  new Marked(createMarkdownMarkedExtension(source))
    .parse(source, { async: false })
    .trim();

it("applies and toggles highlight on a backward Unicode selection without removing emphasis", () => {
  const text = "前文 **中文🙂** 后文";
  const start = text.indexOf("中");
  const state = selected(text, start + 4, start);
  const highlighted = state.update(
    createMarkdownFormattingTransaction(state, "highlight"),
  ).state;
  expect(highlighted.doc.toString()).toBe("前文 ==**中文🙂**== 后文");
  expect(highlighted.selection.main.anchor).toBeGreaterThan(
    highlighted.selection.main.head,
  );
  expect(getMarkdownFormattingContext(highlighted).active.highlight).toBe(true);
  expect(render(highlighted.doc.toString())).toBe(
    "<p>前文 <mark><strong>中文🙂</strong></mark> 后文</p>",
  );
  expect(
    highlighted
      .update(createMarkdownFormattingTransaction(highlighted, "highlight"))
      .state.doc.toString(),
  ).toBe(text);
});

it("copies a subset of highlighted text semantically and can clear only that subset", () => {
  const state = selected("==甲乙丙丁==", 3, 5);
  expect(renderSelectionClipboardFragment(state, render, "markdown")).toBe(
    "==乙丙==",
  );
  expect(renderSelectionClipboardFragment(state, render)).toBe(
    "<p><mark>乙丙</mark></p>",
  );
  const next = state.update(
    createMarkdownFormattingTransaction(state, "clearStyles"),
  ).state;
  expect(render(next.doc.toString())).toBe(
    "<p><mark>甲</mark>乙丙<mark>丁</mark></p>",
  );
});

it("sets a pending highlight at an empty caret and keeps literal equals visible when typing", () => {
  const state = selected("");
  const pending = state.update(
    createMarkdownFormattingTransaction(state, "highlight"),
  ).state;
  expect(pending.doc.length).toBe(0);
  expect(getMarkdownFormattingContext(pending).active.highlight).toBe(true);
  const typed = pending.update({
    changes: { from: 0, insert: "要点=A" },
    selection: { anchor: 4 },
    userEvent: "input.type",
  }).state;
  expect(render(typed.doc.toString())).toBe("<p><mark>要点=A</mark></p>");
});

it("preserves a selected table cell and Markdown literal regions", () => {
  const table = "| A | B |\n| --- | --- |\n| 中文 | `==不转换==` |";
  const from = table.indexOf("中文");
  const state = selected(table, from, from + 2);
  const next = state.update(
    createMarkdownFormattingTransaction(state, "highlight"),
  ).state;
  expect(next.doc.toString()).toBe(table.replace("中文", "==中文=="));
  expect(render(next.doc.toString())).toContain("<td><mark>中文</mark></td>");
  expect(render(next.doc.toString())).toContain("<code>==不转换==</code>");
});

it("keeps equals visible when editing math source in hybrid mode", () => {
  const state = selected("公式 $x==y==$", 6, 6);
  const decorations = collectProgressiveDecorations(state);
  expect(decorations.some((spec) => spec.kind === "complex-inline")).toBe(true);
  expect(
    decorations.some(
      (spec) => spec.kind === "highlight" || spec.syntax?.source === "==",
    ),
  ).toBe(false);
});

it.each([
  [
    "正文 ==含 `a==b` 的代码== 后文",
    "<mark>含 <code>a==b</code> 的代码</mark>",
  ],
  [
    "正文 ==[网址](./a?q==b) 后续==",
    '<mark><a href="./a?q==b">网址</a> 后续</mark>',
  ],
  ["转义 \\==不转换==，三等号 ===不转换===", null],
  ["标题\n===\n\n文本中 ==未闭合", null],
  ["$x==y==$", null],
])(
  "keeps rendering and editing delimiters compatible for %s",
  (source, mark) => {
    const html = render(source);
    if (mark) expect(html).toContain(mark);
    else expect(html).not.toContain("<mark>");
  },
);
