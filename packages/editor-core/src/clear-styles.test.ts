import { undo, redo } from "@codemirror/commands";
import { ensureSyntaxTree } from "@codemirror/language";
import {
  EditorSelection,
  type EditorState,
  type Transaction,
  type TransactionSpec,
} from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { dispatchEditorTransactions } from "./selection-history.js";
import { marked, type Token } from "marked";
import { describe, expect, it } from "vitest";
import { createMarkdownFormattingTransaction } from "./formatting.js";
import {
  createMarkdownAutoPairTransaction,
  createSourceEditorState,
} from "./source-editor.js";
import { getMarkdownFormattingContext } from "./formatting-context.js";

function clear(state: EditorState) {
  let current = state;
  const view = {
    get state() {
      return current;
    },
    update(transactions: readonly Transaction[]) {
      current = transactions.at(-1)!.state;
    },
    dispatch(spec: TransactionSpec) {
      dispatchEditorTransactions([current.update(spec)], view);
    },
  } as unknown as EditorView;
  dispatchEditorTransactions(
    [state.update(createMarkdownFormattingTransaction(state, "clearStyles"))],
    view,
  );
  return current;
}
function select(text: string, from: number, to = from) {
  return createSourceEditorState({ text }).update({
    selection: EditorSelection.single(from, to),
  }).state;
}
function type(state: EditorState, text: string) {
  return state.update({
    ...state.changeByRange((range) => ({
      changes: { from: range.from, to: range.to, insert: text },
      range: EditorSelection.cursor(range.from + text.length),
    })),
    userEvent: "input.type",
  }).state;
}
function html(state: EditorState) {
  return marked
    .parse(state.doc.toString(), { async: false })
    .replaceAll("<!---->", "")
    .trim();
}
function styledLetters(source: string) {
  const letters: { text: string; styles: string[] }[] = [];
  function visit(tokens: readonly Token[], styles: readonly string[] = []) {
    for (const token of tokens) {
      const next = ["strong", "em", "del", "codespan"].includes(token.type)
        ? [...styles, token.type]
        : styles;
      if ("tokens" in token && token.tokens) visit(token.tokens, next);
      else if (
        "text" in token &&
        typeof token.text === "string" &&
        ["text", "codespan", "escape"].includes(token.type)
      )
        for (const text of token.text)
          letters.push({ text, styles: [...next].sort() });
    }
  }
  visit(marked.lexer(source));
  return letters;
}

describe("clear text styles", () => {
  const marks = ["*", "**", "***", "~~", "~~*", "~~**", "~~***"];
  for (const mark of marks)
    for (const code of [false, true])
      for (const [from, to] of [
        [0, 2],
        [1, 3],
        [2, 4],
        [0, 4],
      ] as const)
        for (const reverse of [false, true])
          it(`clears ${mark}, code=${code}, ${from}..${to}, reverse=${reverse}`, () => {
            const closing = mark.startsWith("~~") ? mark.slice(2) + "~~" : mark;
            const source = `${mark}${code ? "`" : ""}ABCD${code ? "`" : ""}${closing}`;
            const offset = mark.length + Number(code);
            const state = clear(
              select(
                source,
                offset + (reverse ? to : from),
                offset + (reverse ? from : to),
              ),
            );
            const before = styledLetters(source);
            expect(styledLetters(state.doc.toString())).toEqual(
              before.map((letter, i) =>
                i >= from && i < to ? { ...letter, styles: [] } : letter,
              ),
            );
            expect(
              state.sliceDoc(
                state.selection.main.from,
                state.selection.main.to,
              ),
            ).toBe("ABCD".slice(from, to));
            expect(
              state.selection.main.anchor > state.selection.main.head,
            ).toBe(reverse);
            const again = clear(state);
            expect(again.doc.toString()).toBe(state.doc.toString());
          });

  it("keeps nested block identities, table pipes, links, code blocks and math", () => {
    const source =
      '> ## **标题**\n>\n> - [x] ~~任务~~\n>\n> | **H** | N |\n> | :--- | ---: |\n> | **`AB\\|CD`** | kept |\n>\n> ```js\n> **literal**\n> ```\n>\n> $$\n> **math**\n> $$\n>\n> [**链接**](dest "title")';
    const expected =
      '> ## 标题\n>\n> - [x] 任务\n>\n> | H | N |\n> | :--- | ---: |\n> | AB\\|CD | kept |\n>\n> ```js\n> **literal**\n> ```\n>\n> $$\n> **math**\n> $$\n>\n> [链接](dest "title")';
    const initial = select(source, 0, source.length);
    expect(
      ensureSyntaxTree(initial, initial.doc.length, Infinity)?.length,
    ).toBe(initial.doc.length);
    const state = clear(initial);
    expect(state.doc.toString()).toBe(expected);
    expect(html(state)).toContain('<td align="left">AB|CD</td>');
    expect(html(state)).toContain('<a href="dest" title="title">链接</a>');
    expect(html(state)).toContain('<code class="language-js">**literal**');
  });

  it("keeps code punctuation literal when removing all surrounding styles", () => {
    const source = "***`**bold** [L](x) <br> $x$`***";
    expect(html(clear(select(source, 0, source.length)))).toBe(
      "<p>**bold** [L](x) &lt;br&gt; $x$</p>",
    );
  });

  it.each(["\n", "\r\n"] as const)(
    "preserves %j and balances a partial linked label",
    (lineSeparator) => {
      const source = `[***ABCD***](../some%20path.md "title")${lineSeparator}${lineSeparator}**kept**`;
      const initial = createSourceEditorState({
        text: source,
        lineSeparator,
      }).update({ selection: EditorSelection.single(5, 7) }).state;
      const state = clear(initial);
      expect(html(state)).toBe(
        '<p><a href="../some%20path.md" title="title"><em><strong>A</strong></em>BC<em><strong>D</strong></em></a></p>\n<p><strong>kept</strong></p>',
      );
      expect(state.sliceDoc()).toContain(
        `${lineSeparator}${lineSeparator}**kept**`,
      );
      expect(
        state.sliceDoc(state.selection.main.from, state.selection.main.to),
      ).toBe("BC");
    },
  );

  it("stops all inherited caret styles without changing old text", () => {
    const source = "~~***`ABCD`***~~";
    const at = source.indexOf("CD");
    let state = clear(select(source, at));
    expect(state.doc.toString()).toBe(source);
    state = clear(state);
    state = type(state, "X");
    expect(styledLetters(state.doc.toString())).toEqual([
      ...styledLetters(source).slice(0, 2),
      { text: "X", styles: [] },
      ...styledLetters(source).slice(2),
    ]);
    const context = getMarkdownFormattingContext(state);
    for (const style of [
      "bold",
      "italic",
      "strikethrough",
      "inlineCode",
    ] as const)
      expect(context.active[style]).toBe(false);
  });

  it("clears pending styles and leaves plain-caret Markdown pairing enabled", () => {
    let state = createSourceEditorState({ text: "" });
    for (const style of [
      "bold",
      "italic",
      "strikethrough",
      "inlineCode",
    ] as const)
      state = state.update(
        createMarkdownFormattingTransaction(state, style),
      ).state;
    state = type(clear(state), "中文😀");
    expect(state.doc.toString()).toBe("中文😀");
    const plain = clear(select("AB", 1));
    expect(createMarkdownAutoPairTransaction(plain, "*")).not.toBeNull();
  });

  it("maps mixed selections and carets and preserves one undo/redo event", () => {
    const source = "**ABCD** plain **EFGH**";
    let state = createSourceEditorState({ text: source }).update({
      selection: EditorSelection.create(
        [
          EditorSelection.range(5, 3),
          EditorSelection.cursor(source.indexOf("GH")),
        ],
        1,
      ),
    }).state;
    const original = state.selection;
    state = clear(state);
    expect(state.selection.mainIndex).toBe(1);
    const cleared = state.doc.toString();
    const dispatch = (transaction: Transaction) => {
      state = transaction.state;
    };
    expect(undo({ state, dispatch })).toBe(true);
    expect(state.doc.toString()).toBe(source);
    expect(state.selection.eq(original)).toBe(true);
    expect(redo({ state, dispatch })).toBe(true);
    expect(state.doc.toString()).toBe(cleared);
    expect(
      state.selection.ranges.every((range) => range.from <= range.to),
    ).toBe(true);
    state = type(state, "X");
    expect(html(state)).toBe(
      "<p><strong>A</strong>X<strong>D</strong> plain <strong>EF</strong>X<strong>GH</strong></p>",
    );
  });

  it("preserves plain text and read-only source", () => {
    const plain = select("中文😀 plain", 0, 10);
    expect(clear(plain).doc.toString()).toBe(plain.doc.toString());
    const readonly = createSourceEditorState({
      text: "***kept***",
      readOnly: true,
    }).update({ selection: EditorSelection.single(0, 10) }).state;
    expect(clear(readonly).doc.toString()).toBe("***kept***");
  });
});
