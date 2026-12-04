export function createPrintStressMarkdown() {
  return [
    "# 中文打印分页验收",
    "",
    "[toc]",
    "",
    "中文、组合字符 é 与 emoji 🙂。正文链接：[外部资料](https://example.com/print)；[文末](#文末验收)。",
    "",
    "## 连续表格",
    "",
    "| 编号 | 中文表头 |",
    "| --- | --- |",
    ...Array.from(
      { length: 55 },
      (_, index) =>
        `| ROW_${String(index).padStart(3, "0")} | 中文内容与正确分页，行末标记。 |`,
    ),
    "",
    "## 连续代码",
    "",
    "```text",
    ...Array.from(
      { length: 55 },
      (_, index) => `CODE_${String(index).padStart(3, "0")} 中文代码正文。`,
    ),
    `WIDE_START_${"abcdefghij".repeat(90)}_WIDE_END`,
    "```",
    "",
    "## 超高单元格",
    "",
    "| 编号 | 超长中文单元格 |",
    "| --- | --- |",
    `| TALL_ROW | ${Array.from({ length: 160 }, (_, index) => `CELL_${String(index).padStart(3, "0")} 中文内容需要跨页完整输出。`).join(" ")} |`,
    "",
    "## 连续引用",
    "",
    ...Array.from(
      { length: 40 },
      (_, index) =>
        `> QUOTE_${String(index).padStart(3, "0")} 中文引用内容需要跨页完整输出。\n>`,
    ),
    "",
    "# 文末验收",
    "",
    "FINAL_MARKER 中文文末正文。",
  ].join("\n");
}
