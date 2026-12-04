import { ensureSyntaxTree } from "@codemirror/language";
import { isolateHistory } from "@codemirror/commands";
import {
  EditorSelection,
  type EditorState,
  type TransactionSpec,
} from "@codemirror/state";
import { containerBreakText } from "./container-prefix.js";
import { editingMarkdownProfile } from "./editing-context.js";
import { recordLiteralSelection } from "./selection-history.js";
import { prosePasteContext } from "./container-paste.js";

export const diagramTemplates = [
  {
    id: "flowchart",
    label: "流程图",
    description: "表示步骤、判断与分支。",
    edit: "处理事项",
    source:
      "flowchart TD\n  A[开始] --> B[处理事项]\n  B --> C{是否完成}\n  C -->|是| D[结束]\n  C -->|否| B",
  },
  {
    id: "sequence",
    label: "时序图",
    description: "表示参与者之间按时间发生的交互。",
    edit: "请求内容",
    source:
      "sequenceDiagram\n  participant U as 用户\n  participant S as 服务\n  U->>S: 请求内容\n  S-->>U: 返回结果",
  },
  {
    id: "class",
    label: "类图",
    description: "表示对象的属性、方法和关系。",
    edit: "用户",
    source:
      'classDiagram\n  class User["用户"]\n  class Order["订单"]\n  User : +String name\n  Order : +Number amount\n  User "1" --> "*" Order : 创建',
  },
  {
    id: "state",
    label: "状态图",
    description: "表示状态变化及其触发条件。",
    edit: "处理中",
    source:
      'stateDiagram-v2\n  state "待开始" as Ready\n  state "处理中" as Working\n  state "已完成" as Done\n  [*] --> Ready\n  Ready --> Working : 开始\n  Working --> Done : 完成\n  Done --> [*]',
  },
  {
    id: "gantt",
    label: "甘特图",
    description: "表示项目任务、日期和依赖关系。",
    edit: "项目计划",
    source:
      "gantt\n  title 项目计划\n  dateFormat YYYY-MM-DD\n  section 准备\n  需求确认 :a, 2026-01-01, 3d\n  section 执行\n  方案实施 :b, after a, 5d\n  检查交付 :after b, 2d",
  },
  {
    id: "pie",
    label: "饼图",
    description: "比较各项数据在整体中的占比。",
    edit: "数据占比",
    source:
      'pie title 数据占比\n  "项目一" : 50\n  "项目二" : 30\n  "项目三" : 20',
  },
] as const;
export type DiagramTemplateId = (typeof diagramTemplates)[number]["id"];

/** Add a complete diagram after the nearest block, inside its existing container. */
export function createDiagramInsertionTransaction(
  state: EditorState,
  id: DiagramTemplateId,
): TransactionSpec | null {
  const template = diagramTemplates.find((item) => item.id === id);
  if (state.readOnly || !template) return null;
  // Never infer a block end from a partial parse of a large or unfinished document.
  const tree = ensureSyntaxTree(state, state.doc.length, 50);
  if (!tree) return null;
  const range = state.selection.main;
  let position = range.to;
  let continuation = "";
  // Front matter belongs to the whole document, even when Lezer parses its rows as prose.
  let frontMatterEnd = -1;
  if (
    state.facet(editingMarkdownProfile).features.frontMatter &&
    state.doc.line(1).text === "---"
  ) {
    for (let number = 2; number <= state.doc.lines; number++) {
      const line = state.doc.line(number);
      if (/^(?:---|\.\.\.)[ \t]*$/u.test(line.text)) {
        frontMatterEnd = line.to;
        break;
      }
    }
  }
  if (position <= frontMatterEnd) position = frontMatterEnd;
  else {
    // Resolve only Markdown nodes; a mounted HTML/JS tree has its own Document root.
    const bias =
      range.empty && position === state.doc.lineAt(position).from ? 1 : -1;
    let node = tree.resolve(position, bias);
    if (
      node.name === "Document" &&
      state.doc.lineAt(position).text.trim() !== ""
    )
      node = tree.resolve(position, -1);
    while (
      node.parent &&
      !["Document", "ListItem", "Blockquote"].includes(node.parent.name)
    )
      node = node.parent;
    // An unclosed fence or raw HTML block can absorb a following Markdown fence.
    if (
      ["HTMLBlock", "CommentBlock", "ProcessingInstructionBlock"].includes(
        node.name,
      ) ||
      (node.name === "FencedCode" && node.getChildren("CodeMark").length < 2)
    )
      return null;
    if (node.name !== "Document") {
      position = Math.max(position, state.doc.lineAt(node.to).to);
      continuation = containerBreakText(state, node, "line")?.slice(1) ?? "";
    } else position = state.doc.lineAt(position).to;
    const emptyContainer = prosePasteContext(state, range.to, -1);
    if (
      emptyContainer &&
      ["ListItem", "Blockquote"].includes(emptyContainer.node.name)
    ) {
      position = state.doc.lineAt(range.to).to;
      continuation = emptyContainer.continuation;
    }
  }
  const lines = ["```mermaid", ...template.source.split("\n"), "```"];
  const body = lines.map((line) => continuation + line).join("\n");
  const before =
    position === 0
      ? ""
      : continuation
        ? "\n" + continuation.trimEnd() + "\n"
        : "\n".repeat(
            Math.max(
              0,
              2 -
                (state.doc
                  .sliceString(Math.max(0, position - 2), position)
                  .match(/\n*$/u)?.[0].length ?? 0),
            ),
          );
  const after =
    position === state.doc.length ||
    state.doc.sliceString(position, position + 2) === "\n\n"
      ? ""
      : "\n" + continuation.trimEnd();
  const insert = before + body + after;
  const from = position + before.length + body.indexOf(template.edit);
  return {
    changes: {
      from: position,
      insert: insert.replaceAll("\n", state.lineBreak),
    },
    selection: EditorSelection.single(from, from + template.edit.length),
    effects: recordLiteralSelection.of(),
    annotations: isolateHistory.of("full"),
    scrollIntoView: true,
    userEvent: "input.diagram.insert",
  };
}
