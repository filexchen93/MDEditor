export const diagramSource = [
  "flowchart TB",
  ...Array.from(
    { length: 12 },
    (_, index) =>
      `  n${index}["步骤 ${String(index + 1).padStart(2, "0")}：${index === 11 ? "完成归档 TALL_LAST" : "中文审批与确认"}"]`,
  ),
  ...Array.from({ length: 11 }, (_, index) => `  n${index} --> n${index + 1}`),
].join("\n");

export const markdown = [
  "# 项目审批与交付",
  "",
  "以下流程需要完整显示十二个步骤，最终归档节点和图后的正文都必须保留。",
  "",
  ...Array.from(
    { length: 5 },
    (_, index) =>
      `说明 ${index + 1}：项目负责人确认需求、接口联调与交付范围，审批记录保持可追溯。\n`,
  ),
  "## 审批流程",
  "",
  "图前说明 CHART_BEFORE：从需求提交到完成归档，所有节点按顺序连接。",
  "",
  "```mermaid",
  diagramSource,
  "```",
  "",
  "图后说明 CHART_AFTER：审批完成后进行交付，不应丢失这一段。",
  "",
  "## 验收结论",
  "",
  "FINAL_MARKER：中文正文和原始图表源码保持原样。",
  "",
].join("\n");
