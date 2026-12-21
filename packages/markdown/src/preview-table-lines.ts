import type { Token, Tokens } from "marked";
import { collectMarkdownExtensionRanges } from "./extensions.js";

function newlines(text: string, from = 0, to = text.length): number {
  let count = 0;
  for (let index = from; index < to; index++)
    if (text.charCodeAt(index) === 10) count++;
  return count;
}

function lineCount(text: string): number {
  let end = text.length;
  while (end > 0 && text.charCodeAt(end - 1) === 10) end--;
  return end === 0 ? 0 : newlines(text, 0, end) + 1;
}

function containsTable(tokens: readonly Token[]): boolean {
  for (const token of tokens) {
    if (token.type === "table") return true;
    if (token.type === "list") {
      if (
        (token as Tokens.List).items.some((item) => containsTable(item.tokens))
      )
        return true;
    } else if (
      ["blockquote", "mdAlert", "mdFootnoteDefinition"].includes(token.type) &&
      "tokens" in token &&
      token.tokens &&
      containsTable(token.tokens)
    ) {
      return true;
    }
  }
  return false;
}

function containsList(tokens: readonly Token[]): boolean {
  for (const token of tokens) {
    if (token.type === "list") return true;
    if (
      ["blockquote", "mdAlert", "mdFootnoteDefinition"].includes(token.type) &&
      "tokens" in token &&
      token.tokens &&
      containsList(token.tokens)
    ) {
      return true;
    }
  }
  return false;
}

export interface PreviewLineRange {
  readonly from: number;
  readonly to: number;
}

/** Preview-only source lines, associated with the parser's actual table tokens. */
export function previewTableRowLines(
  source: string,
  tokens: readonly Token[],
): WeakMap<Token, readonly number[]> {
  const result = new WeakMap<Token, readonly number[]>();
  if (!containsTable(tokens)) return result;
  const visit = (
    children: readonly Token[],
    content: string,
    firstLine: number,
  ) => {
    let cursor = 0;
    let currentLine = firstLine;
    for (const token of children) {
      const found = content.indexOf(token.raw, cursor);
      // Unknown token transformations must not assign a later repeated table
      // the wrong source identity. Its existing block mapping remains usable.
      if (found < 0) return;
      const from = currentLine + newlines(content, cursor, found);
      cursor = found + token.raw.length;
      currentLine = from + newlines(token.raw);
      if (token.type === "table") {
        const table = token as Tokens.Table;
        if (lineCount(table.raw) !== table.rows.length + 2) continue;
        result.set(table, [
          from,
          ...table.rows.map((_, index) => from + index + 2),
        ]);
      } else if (token.type === "blockquote") {
        const quote = token as Tokens.Blockquote;
        // These lexers remove container prefixes while preserving line breaks.
        const withoutEmptyTail = quote.raw.replace(
          /(?:\n {0,3}>[ \t]*)+\n?$/u,
          "",
        );
        if (lineCount(withoutEmptyTail) === lineCount(quote.text))
          visit(quote.tokens, quote.text, from);
      } else if (token.type === "list") {
        const list = token as Tokens.List;
        let itemCursor = 0;
        let itemLine = from;
        for (const item of list.items) {
          const at = list.raw.indexOf(item.raw, itemCursor);
          if (at < 0) break;
          const start = itemLine + newlines(list.raw, itemCursor, at);
          itemCursor = at + item.raw.length;
          itemLine = start + newlines(item.raw);
          if (lineCount(item.raw.trimEnd()) === lineCount(item.text.trimEnd()))
            visit(item.tokens, item.text, start);
        }
      } else if (token.type === "mdAlert" && token.tokens) {
        const text = token.raw
          .split("\n")
          .slice(1)
          .map((line) => line.replace(/^ {0,3}>[ \t]?/u, ""))
          .join("\n")
          .replace(/\n$/u, "");
        visit(token.tokens, text, from + 1);
      } else if (token.type === "mdFootnoteDefinition" && token.tokens) {
        const definition = collectMarkdownExtensionRanges(token.raw).find(
          (range) => range.kind === "footnote-definition" && range.from === 0,
        );
        if (definition?.content !== undefined)
          visit(token.tokens, definition.content, from);
      }
    }
  };
  visit(tokens, source.replace(/\r\n?/gu, "\n"), 1);
  return result;
}

/** Preview-only source line ranges, associated with the parser's actual list-item tokens. */
export function previewListItemLines(
  source: string,
  tokens: readonly Token[],
): WeakMap<Token, PreviewLineRange> {
  const result = new WeakMap<Token, PreviewLineRange>();
  if (!containsList(tokens)) return result;
  const visit = (
    children: readonly Token[],
    content: string,
    firstLine: number,
  ) => {
    let cursor = 0;
    let currentLine = firstLine;
    for (const token of children) {
      const found = content.indexOf(token.raw, cursor);
      if (found < 0) return;
      const from = currentLine + newlines(content, cursor, found);
      cursor = found + token.raw.length;
      currentLine = from + newlines(token.raw);
      if (token.type === "blockquote") {
        const quote = token as Tokens.Blockquote;
        const withoutEmptyTail = quote.raw.replace(
          /(?:\n {0,3}>[ \t]*)+\n?$/u,
          "",
        );
        if (lineCount(withoutEmptyTail) === lineCount(quote.text))
          visit(quote.tokens, quote.text, from);
      } else if (token.type === "list") {
        const list = token as Tokens.List;
        let itemCursor = 0;
        let itemLine = from;
        for (const item of list.items) {
          const at = list.raw.indexOf(item.raw, itemCursor);
          if (at < 0) break;
          const start = itemLine + newlines(list.raw, itemCursor, at);
          itemCursor = at + item.raw.length;
          itemLine = start + newlines(item.raw);
          const span = Math.max(1, lineCount(item.raw));
          result.set(item, { from: start, to: start + span });
          if (lineCount(item.raw.trimEnd()) === lineCount(item.text.trimEnd()))
            visit(item.tokens, item.text, start);
        }
      } else if (token.type === "mdAlert" && token.tokens) {
        const text = token.raw
          .split("\n")
          .slice(1)
          .map((line) => line.replace(/^ {0,3}>[ \t]?/u, ""))
          .join("\n")
          .replace(/\n$/u, "");
        visit(token.tokens, text, from + 1);
      } else if (token.type === "mdFootnoteDefinition" && token.tokens) {
        const definition = collectMarkdownExtensionRanges(token.raw).find(
          (range) => range.kind === "footnote-definition" && range.from === 0,
        );
        if (definition?.content !== undefined)
          visit(token.tokens, definition.content, from);
      }
    }
  };
  visit(tokens, source.replace(/\r\n?/gu, "\n"), 1);
  return result;
}
