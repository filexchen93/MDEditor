import { describe, expect, it } from "vitest";
import {
  clipboardTableMarkdown,
  expandHtmlTableGrid,
  parseClipboardTable,
} from "./clipboard.js";
import { serializeGfmTable } from "./table.js";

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

describe("HTML table span expansion", () => {
  it("expands colspan and rowspan onto aligned columns without shifting later cells", () => {
    const expanded = expandHtmlTableGrid([
      [
        [
          { value: "分类", alignment: "left" },
          { value: "指标", colSpan: 2, alignment: "right" },
        ],
      ],
      [
        [{ value: "中文组", rowSpan: 2 }, { value: "Q1" }, { value: "100" }],
        [{ value: "Q2" }, { value: "200" }],
      ],
    ]);
    expect(expanded).not.toBeNull();
    expect(expanded).not.toBe("exceeded");
    expect(
      serializeGfmTable(
        expanded as Exclude<typeof expanded, null | "exceeded">,
      ),
    ).toBe(
      [
        "| 分类 | 指标 |  |",
        "| :--- | ---: | ---: |",
        "| 中文组 | Q1 | 100 |",
        "|  | Q2 | 200 |",
      ].join("\n"),
    );
  });

  it("handles combined 2x2 spans and rowspan=0 within its section boundary", () => {
    const expanded = expandHtmlTableGrid([
      [
        [{ value: "主块", rowSpan: 2, colSpan: 2 }, { value: "右1" }],
        [{ value: "右2" }],
      ],
      [
        [{ value: "到底", rowSpan: 0 }, { value: "B1" }, { value: "C1" }],
        [{ value: "B2" }, { value: "C2" }],
      ],
      [[{ value: "表尾" }, { value: "汇总" }, { value: "300" }]],
    ]);
    expect(expanded).toEqual({
      header: ["主块", "", "右1"],
      alignments: ["default", "default", "default"],
      rows: [
        ["", "", "右2"],
        ["到底", "B1", "C1"],
        ["", "B2", "C2"],
        ["表尾", "汇总", "300"],
      ],
    });
  });

  it("enforces row and column budgets safely", () => {
    expect(expandHtmlTableGrid([[[{ value: "超宽", colSpan: 201 }]]])).toBe(
      "exceeded",
    );
    expect(
      expandHtmlTableGrid([
        Array.from({ length: 2001 }, () => [{ value: "x" }]),
      ]),
    ).toBe("exceeded");
    expect(expandHtmlTableGrid([])).toBeNull();
  });
});
