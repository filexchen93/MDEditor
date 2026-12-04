import { describe, expect, it } from "vitest";
import { clipboardTableMarkdown, parseClipboardTable } from "./clipboard.js";

describe("spreadsheet clipboard", () => {
  it("reads quoted tabs, CRLF, embedded newlines and doubled quotes", () => {
    const rows = parseClipboardTable(
      '名称\t说明\r\n中文\t"第一行\n第二行\t""引用"""\r\n',
    );
    expect(rows).toEqual([
      ["名称", "说明"],
      ["中文", '第一行\n第二行\t"引用"'],
    ]);
    expect(clipboardTableMarkdown(rows!)).toBe(
      '| 名称 | 说明 |\n| --- | --- |\n| 中文 | 第一行<br>第二行\t"引用" |',
    );
  });
  it("preserves empty cells and escapes Markdown content", () => {
    const rows = parseClipboardTable("A\tB\tC\n1\t\t**a|b**\n");
    expect(rows).toEqual([
      ["A", "B", "C"],
      ["1", "", "**a|b**"],
    ]);
    expect(clipboardTableMarkdown(rows!)).toContain(
      "| 1 |  | \\*\\*a\\|b\\*\\* |",
    );
  });
  it("does not infer a table from code, ragged text, one row or malformed quoting", () => {
    for (const text of [
      "A\tB",
      "A\tB\nC",
      'A\tB\n1\t"unterminated',
      'A\tB\n1\t"x"tail',
    ]) {
      expect(parseClipboardTable(text)).toBeNull();
    }
  });
  it("accepts a single spreadsheet row only when pasting inside an existing table", () => {
    expect(parseClipboardTable("中文\t二\t", true)).toEqual([
      ["中文", "二", ""],
    ]);
    expect(parseClipboardTable("中文\t二\t")).toBeNull();
  });
});
