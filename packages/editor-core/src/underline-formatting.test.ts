import { EditorSelection, type EditorState } from "@codemirror/state";
import { ensureSyntaxTree } from "@codemirror/language";
import type { EditorView } from "@codemirror/view";
import { expect, it } from "vitest";
import { marked } from "marked";
import { createSourceEditorState } from "./source-editor.js";
import {
  createMarkdownFormattingTransaction,
  runMarkdownFormat,
  type MarkdownFormatCommand,
} from "./formatting.js";
import { getMarkdownFormattingContext } from "./formatting-context.js";
import { collectProgressiveDecorations } from "./progressive-rendering.js";
import { renderSelectionClipboardFragment } from "./selection-clipboard.js";

const underline = "underline" as MarkdownFormatCommand;
const selected = (text: string, from = 0, to = text.length) =>
  createSourceEditorState({ text }).update({
    selection: EditorSelection.single(from, to),
  }).state;
const toggle = (state: EditorState, command = underline) =>
  state.update(createMarkdownFormattingTransaction(state, command)).state;
const html = (state: EditorState) =>
  marked
    .parse(state.doc.toString(), { async: false })
    .replaceAll("<!---->", "")
    .trim();
const type = (state: EditorState, text: string) =>
  state.update({
    ...state.changeByRange((range) => ({
      changes: { from: range.from, to: range.to, insert: text },
      range: EditorSelection.cursor(range.from + text.length),
    })),
    userEvent: "input.type",
  }).state;
it.each([false, true])(
  "toggles a Unicode selection with direction backward=%s",
  (backward) => {
    const state = toggle(
      selected("A中文🙂B", backward ? 5 : 1, backward ? 1 : 5),
    );
    expect(html(state)).toBe("<p>A<u>中文🙂</u>B</p>");
    expect(
      state.sliceDoc(state.selection.main.from, state.selection.main.to),
    ).toBe("中文🙂");
    expect(state.selection.main.anchor > state.selection.main.head).toBe(
      backward,
    );
    expect(getMarkdownFormattingContext(state).active[underline]).toBe(true);
    expect(toggle(state).doc.toString()).toBe("A中文🙂B");
  },
);
it.each(["bold", "italic", "strikethrough", "inlineCode"] as const)(
  "combines underline with %s",
  (command) => {
    const state = toggle(toggle(selected("AB"), command));
    const tags = {
      bold: "strong",
      italic: "em",
      strikethrough: "del",
      inlineCode: "code",
    };
    expect(html(state)).toBe(
      `<p><u><${tags[command]}>AB</${tags[command]}></u></p>`,
    );
    expect(getMarkdownFormattingContext(state).active[underline]).toBe(true);
  },
);
it("removes only the middle of an existing underline", () => {
  const state = toggle(selected("<u>ABCD</u>", 4, 6));
  expect(html(state)).toBe("<p><u>A</u>BC<u>D</u></p>");
  expect(
    state.sliceDoc(state.selection.main.from, state.selection.main.to),
  ).toBe("BC");
  expect(getMarkdownFormattingContext(state).active[underline]).toBe(false);
});
it("reports mixed underline and applies it across mixed text", () => {
  const state = selected("<u>A</u> B");
  expect(getMarkdownFormattingContext(state).active[underline]).toBe("mixed");
  expect(html(toggle(state))).toBe("<p><u>A B</u></p>");
});
it("clears underline while preserving the link destination", () => {
  const state = toggle(selected("<u>**[AB](one.md)**</u>"), "clearStyles");
  expect(state.doc.toString()).toBe("[AB](one.md)");
});
it("starts and stops underline at a caret without placeholder text", () => {
  let state = toggle(selected("", 0, 0));
  expect(state.doc.length).toBe(0);
  expect(getMarkdownFormattingContext(state).active[underline]).toBe(true);
  state = type(state, "中文🙂");
  expect(html(state)).toBe("<p><u>中文🙂</u></p>");
  state = toggle(state);
  state = type(state, "尾");
  expect(html(state)).toBe("<p><u>中文🙂</u>尾</p>");
});
it.each(["> ", "- ", "> - [x] ", "## "])(
  "keeps the container prefix %s",
  (prefix) => {
    const source = prefix + "AB";
    const state = toggle(selected(source, prefix.length, source.length));
    expect(state.doc.toString()).toBe(prefix + "<u>AB</u>");
    expect(toggle(state).doc.toString()).toBe(source);
  },
);
it("keeps table pipes and alignment while styling a cell", () => {
  const source = "| H | N |\n| :--- | ---: |\n| ABCD | kept |",
    from = source.indexOf("ABCD") + 1;
  const state = toggle(selected(source, from, from + 2));
  expect(state.doc.toString()).toBe(source.replace("ABCD", "A<u>BC</u>D"));
  expect(toggle(state).doc.toString()).toBe(source);
});
it.each(["```js\nAB\n```", "`AB`", "$$AB$$", "![AB](x.png)"])(
  "keeps protected atom source %s",
  (source) => {
    const from = source.indexOf("AB"),
      state = toggle(selected(source, from, from + 2));
    if (source === "`AB`")
      expect(html(state)).toBe("<p><u><code>AB</code></u></p>");
    else expect(state.doc.toString()).toBe(source);
  },
);
it("parses balanced nested underline and marks it for hybrid rendering", () => {
  const state = selected("<u>A <u>B</u></u>");
  const tree = ensureSyntaxTree(state, state.doc.length, 100)!;
  const names: string[] = [];
  tree.iterate({
    enter: (node) => {
      names.push(node.name);
    },
  });
  expect(names.filter((name) => name === "Underline")).toHaveLength(2);
  expect(
    collectProgressiveDecorations(state).some(
      (s) => (s.kind as string) === "underline",
    ),
  ).toBe(true);
});
it.each(["html", "markdown"] as const)(
  "copies a partial underline selection as %s",
  (format) => {
    const state = selected("<u>ABCD</u>", 4, 6);
    expect(
      renderSelectionClipboardFragment(
        state,
        (s) => marked.parse(s, { async: false }).trim(),
        format,
      ),
    ).toBe(format === "html" ? "<p><u>BC</u></p>" : "<u>BC</u>");
  },
);
it("does not modify a read-only document", () => {
  const state = createSourceEditorState({ text: "AB", readOnly: true }).update({
    selection: EditorSelection.single(0, 2),
  }).state;
  let dispatched = false;
  expect(
    runMarkdownFormat(underline)({
      state,
      dispatch: () => {
        dispatched = true;
      },
    } as unknown as EditorView),
  ).toBe(false);
  expect(dispatched).toBe(false);
  expect(state.doc.toString()).toBe("AB");
});
