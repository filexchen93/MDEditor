import { describe, expect, it } from "vitest";
import { Marked, type Token, type Tokens } from "marked";
import { createMarkdownMarkedExtension } from "./extensions.js";
import { previewTableRowLines } from "./preview-table-lines.js";

function rows(source: string) {
  const parser = new Marked({ async: false, gfm: true });
  parser.use(createMarkdownMarkedExtension(source));
  const tokens = parser.lexer(source);
  const lines = previewTableRowLines(source, tokens);
  const tables: Token[] = [];
  const visit = (children: readonly Token[]) => {
    for (const token of children) {
      if (token.type === "table") tables.push(token);
      if ("tokens" in token && token.tokens) visit(token.tokens);
      if (token.type === "list") {
        const list = token as Tokens.List;
        for (const item of list.items) visit(item.tokens);
      }
    }
  };
  visit(tokens);
  return tables.map((table) => lines.get(table));
}

const table =
  "| H | V |\n| --- | --- |\n| A | repeated |\n| B | escaped \\| 管线🙂 |";

describe("preview table source lines", () => {
  for (const [prefix, continuation] of [
    ["", ""],
    ["> ", "> "],
    ["> > ", "> > "],
    ["- ", "  "],
    ["3. ", "   "],
    ["> - ", ">   "],
    ["- > ", "  > "],
    ["- - ", "    "],
    ["> 3. ", ">    "],
    ["- [x] ", "  "],
  ]) {
    for (const ending of ["\n", "\r\n"]) {
      it(`maps ${JSON.stringify(prefix)} with ${JSON.stringify(ending)}`, () => {
        const content = table
          .split("\n")
          .map((line, index) => (index === 0 ? prefix : continuation) + line)
          .join("\n");
        const source = ("Before\n\n" + content + "\n\nAfter").replaceAll(
          "\n",
          ending,
        );
        expect(rows(source)).toEqual([[3, 5, 6]]);
      });
    }
  }

  it("distinguishes identical tables by their ordered source positions", () => {
    expect(rows(table + "\n\nBetween\n\n" + table)).toEqual([
      [1, 3, 4],
      [8, 10, 11],
    ]);
  });

  it("distinguishes two tables inside one quoted list item", () => {
    const source =
      "> - " +
      table.replaceAll("\n", "\n>   ") +
      "\n>\n>   Between\n>\n>   " +
      table.replaceAll("\n", "\n>   ");
    expect(rows(source)).toEqual([
      [1, 3, 4],
      [8, 10, 11],
    ]);
  });

  it("maps alert body rows after its separate title line", () => {
    expect(rows("> [!NOTE]\n> " + table.replaceAll("\n", "\n> "))).toEqual([
      [2, 4, 5],
    ]);
  });

  it("maps referenced footnote table rows without their definition prefix", () => {
    const source = "Reference[^n]\n\n[^n]: " + table.replaceAll("\n", "\n    ");
    expect(rows(source)).toEqual([[3, 5, 6]]);
  });

  it("counts blank lines and intervening code as physical source lines", () => {
    expect(rows("```md\n" + table + "\n```\n\n" + table)).toEqual([
      [8, 10, 11],
    ]);
  });

  it("does not invent rows for code containing a table", () => {
    expect(rows("```md\n" + table + "\n```")).toEqual([]);
  });

  it("maps a header-only table", () => {
    expect(rows("| H | V |\n| --- | --- |")).toEqual([[1]]);
  });

  it("accepts a final row without a trailing pipe", () => {
    expect(rows("H | V\n--- | ---\nA | B")).toEqual([[1, 3]]);
  });

  it("does not mutate source tokens", () => {
    const parser = new Marked({ async: false, gfm: true });
    const tokens = parser.lexer(table);
    const before = JSON.stringify(tokens);
    previewTableRowLines(table, tokens);
    expect(JSON.stringify(tokens)).toBe(before);
  });

  it("does not guess through an unmatched transformed token", () => {
    const tokens = new Marked().lexer(table);
    expect(
      previewTableRowLines(table, [
        { type: "unknown", raw: "not in source" },
        ...tokens,
      ]).get(tokens[0]!),
    ).toBeUndefined();
  });

  it("maps a table followed by empty quote lines", () => {
    expect(rows("> " + table.replaceAll("\n", "\n> ") + "\n>\n>\n")).toEqual([
      [1, 3, 4],
    ]);
  });

  it("does not read raw document bodies when there are no parsed tables", () => {
    const token: Token = {
      type: "paragraph",
      text: "ordinary prose",
      tokens: [],
      get raw(): string {
        throw new Error("Unnecessary body scan");
      },
    };
    expect(
      previewTableRowLines("ordinary prose", [token]).get(token),
    ).toBeUndefined();
  });
});
