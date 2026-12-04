export const tableColumnUrl = `https://example.com/${"abcdefghij".repeat(60)}`;

export function createUnbalancedTableMarkdown() {
  return [
    "表格前的正文。",
    "",
    "| 编号 | 超长中文单元格 |",
    "| --- | --- |",
    `| TALL_ROW | ${Array.from({ length: 16 }, (_, index) => `TCELL_${String(index).padStart(3, "0")} 中文内容应正常换行并保留短标签。`).join(" ")} |`,
    "",
    "表格后的正文。",
  ].join("\n");
}

export function createTableColumnMarkdown() {
  return [
    "# 表格列宽验收",
    "",
    createUnbalancedTableMarkdown(),
    "",
    "## 长链接",
    "",
    "| 键 | 值 |",
    "| --- | --- |",
    `| URL | ${tableColumnUrl} |`,
    "",
    "## 十二列",
    "",
    `| ${Array.from({ length: 12 }, (_, index) => `列${index + 1}`).join(" | ")} |`,
    `| ${Array.from({ length: 12 }, (_, index) => (index % 3 === 0 ? ":---" : index % 3 === 1 ? ":---:" : "---:")).join(" | ")} |`,
    `| ${Array.from({ length: 12 }, (_, index) => `WIDE_${String(index).padStart(3, "0")}`).join(" | ")} |`,
    "",
    "COLUMN_FINAL_MARKER 中文文末。",
  ].join("\n");
}
