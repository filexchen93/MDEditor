import { describe, expect, it, vi } from "vitest";
import { EditorSelection, EditorState } from "@codemirror/state";
import { markdown } from "@codemirror/lang-markdown";
import {
  ensureSyntaxTree,
  syntaxTree,
  syntaxTreeAvailable,
} from "@codemirror/language";
import { createSourceEditorState } from "./source-editor.js";
import {
  canEditCodeFenceInfo,
  isCodeFenceRange,
  prepareCodeFenceInfo,
} from "./code-language.js";
import { getMarkdownFormattingContext } from "./formatting-context.js";
import { getHeadingLevelAvailability } from "./heading-format.js";
import {
  createTableEditTransaction,
  getTableEditAvailability,
} from "./table.js";

// Expend the real parser's initial time budget, then let its context finish.
// No synthetic tree or parser replacement: the immutable state's published tree
// remains old until a later transaction, just as after budget-limited parsing.
function pending(
  text: string,
  anchor: number,
  head = anchor,
  plain = false,
  readOnly = false,
) {
  let clock = 0;
  const mocked = vi
    .spyOn(Date, "now")
    .mockImplementation(() => (clock += 1000));
  try {
    const initial = plain
      ? EditorState.create({ doc: text, extensions: [markdown()] })
      : createSourceEditorState({ text, readOnly });
    return initial.update({ selection: EditorSelection.single(anchor, head) })
      .state;
  } finally {
    mocked.mockRestore();
  }
}
function completed(state: EditorState) {
  const published = syntaxTree(state);
  expect(syntaxTreeAvailable(state, state.doc.length)).toBe(false);
  const parsed = ensureSyntaxTree(state, state.doc.length, 1000);
  expect(parsed).not.toBeNull();
  expect(parsed).not.toBe(published);
  expect(syntaxTree(state)).toBe(published);
  return published;
}

describe("toolbar feedback between completed parsing and tree publication", () => {
  for (const prefix of ["", "> ", "- ", "> - "])
    for (const marker of ["````", "~~~~"])
      for (const reverse of [false, true])
        it(`enables code language for ${JSON.stringify(prefix)} ${marker}, reverse=${reverse}`, () => {
          const continuation = prefix.replace("- ", "  ");
          const text =
            "Before 中文🙂\n\n" +
            [
              prefix + marker + ' javascript title="例子"',
              continuation + 'const 消息 = "你好🙂";',
              continuation + marker,
            ].join("\n") +
            "\n\nAfter";
          const at = text.indexOf("你好🙂"),
            state = pending(
              text,
              at + (reverse ? 2 : 1),
              at + (reverse ? 1 : 2),
            );
          const published = completed(state),
            target = prepareCodeFenceInfo(state)!;
          expect(target).not.toBeNull();
          expect(canEditCodeFenceInfo(state)).toBe(true);
          expect(isCodeFenceRange(state, target)).toBe(true);
          const context = getMarkdownFormattingContext(state);
          expect(context.codeLanguage).toBe(true);
          expect(context.active.codeBlock).toBe(true);
          expect(state.doc.toString()).toBe(text);
          expect(state.selection.main.anchor).toBe(at + (reverse ? 2 : 1));
          expect(state.selection.main.head).toBe(at + (reverse ? 1 : 2));
          expect(syntaxTree(state)).toBe(published);
        });

  for (const [name, source] of [
    ["bold", "**内容🙂**"],
    ["italic", "*内容🙂*"],
    ["strikethrough", "~~内容🙂~~"],
    ["underline", "<u>内容🙂</u>"],
    ["inlineCode", "`内容🙂`"],
  ] as const)
    for (const caret of [false, true])
      it(`reports ${name} at ${caret ? "caret" : "selection"} without a publication transaction`, () => {
        const text = "Before\n\n" + source + "\n\nAfter",
          at = text.indexOf("内容");
        const state = pending(text, at + 1, caret ? at + 1 : at + 2),
          published = completed(state);
        expect(getMarkdownFormattingContext(state).active[name]).toBe(true);
        expect(state.doc.toString()).toBe(text);
        expect(syntaxTree(state)).toBe(published);
      });

  for (const [body, expected] of [
    ["## 内容", { heading2: true }],
    ["> 内容", { blockquote: true }],
    ["- 内容", { bulletList: true }],
    ["7. 内容", { orderedList: true }],
    ["- [x] 内容", { taskList: true }],
  ] as const)
    it(`reports block context ${body} before publication`, () => {
      const text = "Before\n\n" + body + "\n\nAfter",
        at = text.indexOf("内容");
      const state = pending(text, at + 1),
        published = completed(state);
      expect(getMarkdownFormattingContext(state).active).toMatchObject(
        expected,
      );
      expect(syntaxTree(state)).toBe(published);
    });

  it("reuses the completed parser in an ordinary CodeMirror state", () => {
    const text = "```js\n内容🙂\n```",
      state = pending(text, text.indexOf("内容") + 1, undefined, true);
    const published = completed(state);
    expect(canEditCodeFenceInfo(state)).toBe(true);
    expect(syntaxTree(state)).toBe(published);
  });

  it("does not start parsing when checking an unavailable fence", () => {
    const text = "Before\n\n```js\n内容🙂\n```",
      state = pending(text, text.indexOf("内容") + 1),
      published = syntaxTree(state);
    expect(syntaxTreeAvailable(state, state.doc.length)).toBe(false);
    const clock = vi.spyOn(Date, "now");
    try {
      expect(canEditCodeFenceInfo(state)).toBe(false);
      expect(
        isCodeFenceRange(state, { from: text.indexOf("```"), to: text.length }),
      ).toBe(false);
      expect(clock).not.toHaveBeenCalled();
    } finally {
      clock.mockRestore();
    }
    expect(syntaxTreeAvailable(state, state.doc.length)).toBe(false);
    expect(syntaxTree(state)).toBe(published);
  });

  for (const text of ["普通文字", "`内容🙂`", "    内容🙂"])
    it(`keeps language editing unavailable for ${JSON.stringify(text)}`, () => {
      const state = pending(text, Math.min(2, text.length));
      completed(state);
      expect(canEditCodeFenceInfo(state)).toBe(false);
      expect(isCodeFenceRange(state, { from: 0, to: text.length })).toBe(false);
    });

  it("rejects a cross-block selection even with a completed context", () => {
    const text = "```js\n内容🙂\n```\n\nAfter",
      state = pending(text, 1, text.length);
    completed(state);
    expect(canEditCodeFenceInfo(state)).toBe(false);
  });

  it("refreshes cached heading actions when the same state's context completes", () => {
    const text = "Before\n\n## 内容\n\nAfter",
      state = pending(text, text.indexOf("内容") + 1);
    expect(getHeadingLevelAvailability(state)).toEqual({
      promote: false,
      demote: false,
    });
    const published = completed(state);
    expect(getHeadingLevelAvailability(state)).toEqual({
      promote: true,
      demote: true,
    });
    expect(getMarkdownFormattingContext(state).headingAdjustment).toEqual({
      promote: true,
      demote: true,
    });
    expect(syntaxTree(state)).toBe(published);
  });

  it("treats a style boundary's literal text inside code as selected code content", () => {
    const text = "Before\n\n`<!---->`\n\nAfter",
      at = text.indexOf("<!---->"),
      state = pending(text, at, at + 7);
    const published = completed(state);
    expect(getMarkdownFormattingContext(state).active.inlineCode).toBe(true);
    expect(syntaxTree(state)).toBe(published);
  });

  it("keeps a read-only fence's language command disabled after completion", () => {
    const text = "```js\n内容🙂\n```",
      state = pending(text, text.indexOf("内容") + 1, undefined, false, true);
    completed(state);
    expect(canEditCodeFenceInfo(state)).toBe(false);
    expect(prepareCodeFenceInfo(state)).toBeNull();
    expect(getMarkdownFormattingContext(state).codeLanguage).toBe(false);
  });

  it("does not reuse the previous document's completed fence after replacement", () => {
    const text = "```js\n内容🙂\n```",
      initial = pending(text, text.indexOf("内容") + 1);
    completed(initial);
    const next = initial.update({
      changes: { from: 0, to: initial.doc.length, insert: "ordinary text" },
      selection: { anchor: 3 },
    }).state;
    expect(ensureSyntaxTree(next, next.doc.length, 1000)).not.toBeNull();
    expect(canEditCodeFenceInfo(next)).toBe(false);
    expect(getMarkdownFormattingContext(next).active.codeBlock).toBe(false);
    expect(next.doc.toString()).toBe("ordinary text");
  });

  for (const body of [
    "```js\n内容🙂\n```",
    "**内容🙂**",
    "## 内容🙂",
    "> - ## **内容🙂**",
  ])
    it(`returns a consistent first snapshot when availability work completes parsing for ${JSON.stringify(body)}`, () => {
      const text = "Before\n\n" + body + "\n\nAfter",
        at = text.indexOf("内容");
      const state = pending(text, at + 1, at + 2),
        published = syntaxTree(state);
      expect(syntaxTreeAvailable(state, state.selection.main.to)).toBe(false);
      const first = getMarkdownFormattingContext(state);
      expect(syntaxTreeAvailable(state, state.selection.main.to)).toBe(true);
      const second = getMarkdownFormattingContext(state);
      expect(first.active).toEqual(second.active);
      expect(first.heading).toBe(second.heading);
      expect(first.headingAdjustment).toEqual(second.headingAdjustment);
      expect(first.codeLanguage).toBe(second.codeLanguage);
      expect(syntaxTree(state)).toBe(published);
      expect(state.doc.toString()).toBe(text);
    });

  it("retains the 512-line feedback bound without invoking availability parsing for a large selection", () => {
    const text = "ordinary text line\n".repeat(600),
      state = pending(text, 0, text.length),
      published = syntaxTree(state);
    expect(syntaxTreeAvailable(state, text.length)).toBe(false);
    const context = getMarkdownFormattingContext(state);
    expect(context.heading).toBe("mixed");
    expect(context.active.codeBlock).toBe("mixed");
    expect(context.codeLanguage).toBeUndefined();
    expect(context.hardBreak).toBeUndefined();
    expect(syntaxTreeAvailable(state, text.length)).toBe(false);
    expect(syntaxTree(state)).toBe(published);
  });

  for (const prefix of ["", "> ", "- ", "> - "])
    for (const widget of [false, true])
      it(`reads completed table cells and aligns the right column in ${JSON.stringify(prefix)}, widget=${widget}`, () => {
        const continuation = prefix.replace("- ", "  ");
        const text =
          "Before\n\n" +
          [
            prefix + "| H | N |",
            continuation + "| --- | --- |",
            continuation + "| r1 | v1 |",
            continuation + "| r2 | v2 |",
          ].join("\n") +
          "\n\nAfter";
        const at = text.indexOf("v1") + 1,
          state = pending(text, at),
          published = completed(state);
        const parsed = ensureSyntaxTree(state, state.doc.length, 0)!;
        let node = parsed.resolve(at, 1);
        while (node.parent && node.name !== "Table") node = node.parent;
        expect(node.name).toBe("Table");
        const owner = widget
          ? { from: node.from, to: node.to, row: 1, column: 1 }
          : undefined;
        const available = getTableEditAvailability(state, owner);
        expect(available.addRowAfter).toBe(true);
        expect(available.alignRight).toBe(true);
        const spec = createTableEditTransaction(state, "alignRight", owner);
        expect(spec).not.toBeNull();
        expect(state.update(spec!).state.doc.toString()).toBe(
          text.replace("| --- | --- |", "| --- | ---: |"),
        );
        expect(syntaxTree(state)).toBe(published);
        expect(state.doc.toString()).toBe(text);
      });
});
