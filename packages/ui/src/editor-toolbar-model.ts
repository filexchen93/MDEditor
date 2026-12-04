import type {
  MarkdownFormatCommand,
  MarkdownFormattingContext,
  TableAlignment,
  TableEditCommand,
} from "@mdeditor/editor-core";
import type { AppCommand } from "./command-model.js";
import {
  writingShortcutLabels,
  isListShortcutAvailable,
  isInsertionShortcutAvailable,
  isHeadingShortcutAvailable,
  getCodeBlockShortcut,
  getCodeBlockShortcutAliases,
} from "./format-shortcuts.js";
export type WritingFormatCommand =
  | MarkdownFormatCommand
  | "alert"
  | "documentInfo"
  | "textSnippets"
  | "writingSymbols";
export type WritingLinkCommand = "openLink" | "copyLink" | "removeLink";
export type WritingToolbarCommand = WritingFormatCommand | WritingLinkCommand;

export function isWritingLinkCommand(
  command: string,
): command is WritingLinkCommand {
  return (
    command === "openLink" || command === "copyLink" || command === "removeLink"
  );
}

export function isHeadingAdjustmentAvailable(
  command: WritingFormatCommand,
  context:
    Pick<MarkdownFormattingContext, "headingAdjustment"> | null | undefined,
): boolean {
  if (command !== "promoteHeading" && command !== "demoteHeading") return true;
  if (context == null) return false;
  return (
    context.headingAdjustment?.[
      command === "promoteHeading" ? "promote" : "demote"
    ] ?? true
  );
}

export type ToolbarAction<
  Command extends WritingToolbarCommand = WritingToolbarCommand,
> = {
  readonly command: Command;
  readonly label: string;
  readonly title: string;
  readonly group: "文字" | "段落与列表" | "插入" | "标题" | "定位" | "链接操作";
  readonly shortcut?: string;
  readonly keywords?: string;
};
type FormatAction = ToolbarAction<WritingFormatCommand>;
export const linkToolbarActions: readonly (ToolbarAction<WritingLinkCommand> & {
  readonly paletteId: string;
})[] = [
  {
    command: "openLink",
    paletteId: "open-current-link",
    label: "打开链接",
    title: "打开链接",
    group: "链接操作",
    keywords: "open hyperlink follow link 跟随链接",
  },
  {
    command: "copyLink",
    paletteId: "copy-link-address",
    label: "复制链接地址",
    title: "复制链接地址",
    group: "链接操作",
    keywords: "copy hyperlink address url 复制网址",
  },
  {
    command: "removeLink",
    paletteId: "remove-current-link",
    label: "移除链接",
    title: "移除链接",
    group: "链接操作",
    keywords: "unlink remove hyperlink 取消超链接 解除链接",
  },
];
export const linkUnavailableReason = "请先将光标放在链接内";
export const removeLinkUnavailableReason =
  "请在可编辑文档中将光标放在单个链接内，或选择该链接中的文字";
export const inlineMathUnavailableReason =
  "请将光标置于可编辑正文、标题或表格单元格，或选中同一行内的公式文本";
export const tableFromTextUnavailableReason =
  "请选择至少两行列数一致的 CSV 或制表符数据";
export const textFormattingActions = [
  {
    command: "bold",
    label: "粗体",
    title: "粗体（Ctrl/⌘ B）",
    group: "文字",
    shortcut: "Ctrl/⌘ B",
  },
  {
    command: "italic",
    label: "斜体",
    title: "斜体（Ctrl/⌘ I）",
    group: "文字",
    shortcut: "Ctrl/⌘ I",
  },
  {
    command: "strikethrough",
    label: "删除线",
    title: "删除线",
    group: "文字",
    shortcut: writingShortcutLabels.strikethrough,
  },
  {
    command: "underline",
    label: "下划线",
    title: "下划线",
    group: "文字",
    shortcut: writingShortcutLabels.underline,
    keywords: "underline 下画线 底线",
  },
  {
    command: "superscript",
    label: "上标",
    title: "上标",
    group: "文字",
    keywords: "superscript sup 指数",
  },
  {
    command: "subscript",
    label: "下标",
    title: "下标",
    group: "文字",
    keywords: "subscript sub 化学式",
  },
  {
    command: "highlight",
    label: "高亮文字",
    title: "高亮文字",
    group: "文字",
    keywords: "高亮 标记重点 荧光笔 highlight mark ==",
  },
  {
    command: "inlineCode",
    label: "行内代码",
    title: "行内代码",
    group: "文字",
    shortcut: writingShortcutLabels.inlineCode,
  },
  {
    command: "link",
    label: "链接",
    title: "链接（Ctrl/⌘ K）",
    group: "文字",
    shortcut: "Ctrl/⌘ K",
  },
  {
    command: "clearStyles",
    label: "清除样式",
    title: "清除文字样式",
    group: "文字",
    shortcut: "Ctrl/⌘ \\",
    keywords: "清除格式 清除样式 clear format remove formatting",
  },
] as const satisfies readonly FormatAction[];

export const formattingActions: readonly FormatAction[] = [
  ...textFormattingActions,
  {
    command: "paragraph",
    label: "正文",
    title: "正文",
    group: "标题",
    shortcut: "Ctrl/⌘ 0",
  },
  ...(["一", "二", "三", "四", "五", "六"] as const).map(
    (name, index): FormatAction => ({
      command: `heading${index + 1}` as MarkdownFormatCommand,
      label: `${name}级标题`,
      title: `${name}级标题`,
      group: "标题",
      shortcut: `Ctrl/⌘ ${index + 1}`,
      keywords: `标题${index + 1} ${index + 1}级标题 h${index + 1}`,
    }),
  ),
  {
    command: "promoteHeading",
    label: "提升标题级别",
    title: "提升标题级别",
    group: "标题",
    shortcut: writingShortcutLabels.promoteHeading,
    keywords:
      "标题升一级 标题升级 升级标题 promote heading increase heading level 保留正文",
  },
  {
    command: "demoteHeading",
    label: "降低标题级别",
    title: "降低标题级别",
    group: "标题",
    shortcut: writingShortcutLabels.demoteHeading,
    keywords:
      "标题降一级 标题降级 降级标题 demote heading decrease heading level 保留正文",
  },
  {
    command: "bulletList",
    label: "项目列表",
    title: "无序列表",
    group: "段落与列表",
    shortcut: writingShortcutLabels.bulletList,
  },
  {
    command: "orderedList",
    label: "编号列表",
    title: "有序列表",
    group: "段落与列表",
    shortcut: writingShortcutLabels.orderedList,
  },
  {
    command: "taskList",
    label: "任务",
    title: "插入任务",
    group: "段落与列表",
    keywords: "任务列表 待办 todo checklist",
  },
  {
    command: "blockquote",
    label: "引用",
    title: "引用块",
    group: "段落与列表",
    shortcut: writingShortcutLabels.blockquote,
  },
  {
    command: "taskComplete",
    label: "标记任务完成",
    title: "标记任务完成",
    group: "段落与列表",
    keywords: "勾选 完成 task check complete done",
  },
  {
    command: "taskIncomplete",
    label: "标记任务未完成",
    title: "标记任务未完成",
    group: "段落与列表",
    keywords: "取消勾选 未完成 task uncheck incomplete todo",
  },
  {
    command: "indentList",
    label: "增加缩进",
    title: "增加列表缩进",
    group: "段落与列表",
    shortcut: "Tab",
    keywords: "子列表 降级 列表层级 缩进 indent nested list",
  },
  {
    command: "outdentList",
    label: "减少缩进",
    title: "减少列表缩进",
    group: "段落与列表",
    shortcut: "Shift+Tab",
    keywords: "提升 上一级 列表层级 缩进 outdent lift list",
  },
  {
    command: "codeBlock",
    label: "代码块",
    title: "围栏代码块",
    group: "插入",
    shortcut: writingShortcutLabels.codeBlock,
  },
  {
    command: "image",
    label: "图片",
    title: "插入图片",
    group: "插入",
    shortcut: writingShortcutLabels.image,
  },
  {
    command: "table",
    label: "表格",
    title: "插入表格",
    group: "插入",
    shortcut: writingShortcutLabels.table,
  },
  {
    command: "tableFromText",
    label: "选区转表格",
    title: "选区转表格",
    group: "插入",
    keywords: "文本转表格 数据转表格 convert CSV TSV spreadsheet 逗号 制表符",
  },
  {
    command: "textSnippets",
    label: "文本片段",
    title: "文本片段",
    group: "插入",
    keywords: "snippet template 模板 常用内容 创建 管理 保存选区",
  },
  {
    command: "writingSymbols",
    label: "表情与符号",
    title: "插入表情与符号",
    group: "插入",
    keywords: "emoji symbol 表情符号 Unicode 箭头 对勾 颜文字",
  },
  {
    command: "footnote",
    label: "脚注",
    title: "插入或编辑脚注",
    group: "插入",
    keywords: "注脚 注释 footnote note reference",
  },
  {
    command: "footnoteNavigate",
    label: "跳转脚注 / 返回正文",
    title: "跳转脚注或返回正文引用",
    group: "定位",
    shortcut: "Ctrl/⌘ Alt Enter",
    keywords: "脚注跳转 返回引用 定位注释 footnote jump return reference",
  },
  {
    command: "alert",
    label: "提示块",
    title: "插入或编辑提示块",
    group: "插入",
    keywords:
      "提示 警告 重要 注意 技巧 说明 callout alert admonition note tip warning important caution",
  },
  {
    command: "diagram",
    label: "图表",
    title: "插入图表",
    group: "插入",
    keywords:
      "Mermaid 流程图 时序图 类图 状态图 甘特图 饼图 diagram flowchart sequence gantt pie",
  },
  {
    command: "inlineMath",
    label: "行内公式",
    title: "插入行内公式",
    group: "插入",
    keywords: "行内数学 数学表达式 LaTeX KaTeX inline math equation",
  },
  {
    command: "mathBlock",
    label: "数学块",
    title: "插入 KaTeX 数学块",
    group: "插入",
    shortcut: writingShortcutLabels.mathBlock,
  },
  {
    command: "horizontalRule",
    label: "分隔线",
    title: "插入水平线",
    group: "插入",
  },
  {
    command: "hardBreak",
    label: "硬换行",
    title: "插入硬换行",
    group: "插入",
    shortcut: writingShortcutLabels.hardBreak,
    keywords: "段内断行 导出换行 hard line break newline br",
  },
  {
    command: "documentInfo",
    label: "文档信息",
    title: "编辑文档信息",
    group: "插入",
    keywords: "标题 作者 日期 元数据 YAML front matter metadata cover 封面",
  },
  { command: "toc", label: "目录", title: "插入目录", group: "插入" },
  {
    command: "pageBreak",
    label: "分页",
    title: "插入打印分页标记",
    group: "插入",
  },
];
export function getFormatShortcut(
  action: ToolbarAction,
  reservedShortcuts: readonly string[] = [],
): string | undefined {
  if (action.command === "codeBlock")
    return getCodeBlockShortcut(reservedShortcuts);
  if (
    (action.command === "promoteHeading" ||
      action.command === "demoteHeading") &&
    !isHeadingShortcutAvailable(action.command, reservedShortcuts)
  )
    return undefined;
  if (
    (action.command === "orderedList" || action.command === "bulletList") &&
    !isListShortcutAvailable(action.command, reservedShortcuts)
  )
    return undefined;
  if (
    (action.command === "table" || action.command === "mathBlock") &&
    !isInsertionShortcutAvailable(action.command, reservedShortcuts)
  )
    return undefined;
  return action.shortcut;
}

export function getIndentAction(
  action: ToolbarAction,
  context?: Pick<MarkdownFormattingContext, "codeIndentation" | "list"> | null,
) {
  if (action.command !== "indentList" && action.command !== "outdentList")
    return undefined;
  const increase = action.command === "indentList";
  if (context?.codeIndentation) {
    const label = increase ? "增加代码缩进" : "减少代码缩进";
    return {
      label,
      title: label,
      keywords: increase ? "代码行 code indent" : "代码行 code outdent dedent",
      shortcut: undefined,
      unavailableReason:
        increase || context.codeIndentation.outdent !== false
          ? undefined
          : "所选代码行已无可减少的缩进",
    };
  }
  return {
    label: action.label,
    title: action.title,
    keywords: action.keywords,
    shortcut: action.shortcut,
    unavailableReason: context?.list?.[increase ? "indent" : "outdent"]
      ? undefined
      : increase
        ? "先将光标放入有前一同级项的列表正文"
        : "先将光标放入嵌套列表正文",
  };
}

export function createFormattingCommands(
  onFormat: (command: WritingFormatCommand) => void,
  disabled: boolean,
  navigationDisabled = disabled,
  reservedShortcuts: readonly string[] = [],
  context?: Pick<MarkdownFormattingContext, "codeIndentation" | "list"> | null,
): readonly AppCommand[] {
  return formattingActions.map((action) => {
    const indent = getIndentAction(action, context);
    const detail = indent ?? action;
    return {
      id: `format-${action.command}`,
      label: `${action.group === "定位" ? "定位" : "格式"}：${detail.label}`,
      keywords: [action.command, detail.title, action.group, detail.keywords]
        .filter(Boolean)
        .join(" "),
      shortcut: indent
        ? indent.shortcut
        : getFormatShortcut(action, reservedShortcuts),
      shortcutAliases:
        action.command === "codeBlock"
          ? getCodeBlockShortcutAliases(reservedShortcuts)
          : undefined,
      disabled:
        action.group === "定位"
          ? navigationDisabled
          : disabled || Boolean(indent?.unavailableReason),
      disabledReason: indent?.unavailableReason,
      run: () => onFormat(action.command),
    };
  });
}
export const defaultToolbarCommands: readonly WritingFormatCommand[] = [
  "bold",
  "italic",
  "underline",
  "link",
  "inlineCode",
  "strikethrough",
  "bulletList",
  "orderedList",
  "taskList",
  "blockquote",
  "codeBlock",
  "image",
  "table",
];
export const pinnableToolbarActions: readonly ToolbarAction[] = [
  ...formattingActions.filter((action) => action.group !== "标题"),
  ...linkToolbarActions,
];
const pinnableActionsByCommand = new Map<string, ToolbarAction>(
  pinnableToolbarActions.map((action) => [action.command, action]),
);

export function parseToolbarCommands(
  value: unknown,
): readonly WritingToolbarCommand[] {
  if (!Array.isArray(value)) return defaultToolbarCommands;
  const commands = new Set<WritingToolbarCommand>();
  for (const candidate of value) {
    if (typeof candidate !== "string") continue;
    const action = pinnableActionsByCommand.get(candidate);
    if (action) commands.add(action.command);
  }
  return value.length > 0 && commands.size === 0
    ? defaultToolbarCommands
    : [...commands];
}

export function toolbarActionsFor(
  commands: readonly WritingToolbarCommand[],
): readonly ToolbarAction[] {
  return commands.flatMap((command) => {
    const action = pinnableActionsByCommand.get(command);
    return action ? [action] : [];
  });
}
export const tableActions: readonly {
  readonly command: TableEditCommand;
  readonly label: string;
  readonly alignment?: TableAlignment;
  readonly shortcut?: string;
  readonly keywords?: string;
  readonly selectionOnly?: boolean;
}[] = [
  {
    command: "addRowBefore",
    label: "上方插入行",
    keywords: "insert row above",
  },
  { command: "addRowAfter", label: "下方插入行", keywords: "insert row below" },
  {
    command: "deleteRow",
    label: "删除行",
    shortcut: "Ctrl/⌘ Shift Backspace",
    keywords: "delete row",
  },
  {
    command: "deleteSelectedRows",
    label: "删除所选行",
    keywords: "delete selected rows 批量删除行 删除多行",
    selectionOnly: true,
  },
  { command: "moveRowUp", label: "上移行", keywords: "move row up" },
  { command: "moveRowDown", label: "下移行", keywords: "move row down" },
  {
    command: "duplicateRow",
    label: "复制数据行到下方",
    keywords: "duplicate data row 就地复制行",
  },
  {
    command: "addColumnBefore",
    label: "左侧插入列",
    keywords: "insert column before",
  },
  {
    command: "addColumnAfter",
    label: "右侧插入列",
    keywords: "insert column after",
  },
  { command: "deleteColumn", label: "删除列", keywords: "delete column" },
  {
    command: "deleteSelectedColumns",
    label: "删除所选列",
    keywords: "delete selected columns 批量删除列 删除多列",
    selectionOnly: true,
  },
  { command: "moveColumnLeft", label: "左移列", keywords: "move column left" },
  {
    command: "moveColumnRight",
    label: "右移列",
    keywords: "move column right",
  },
  {
    command: "sortColumnAscending",
    label: "按当前列升序",
    keywords: "sort column ascending 按列排序 从小到大",
  },
  {
    command: "sortColumnDescending",
    label: "按当前列降序",
    keywords: "sort column descending 按列排序 从大到小",
  },
  {
    command: "formatTableSource",
    label: "整理表格源码",
    keywords:
      "format table source pretty print align pipes format markdown 规范表格 对齐管道线",
  },
  {
    command: "alignDefault",
    label: "默认对齐",
    alignment: "default",
    keywords: "align default",
  },
  {
    command: "alignLeft",
    label: "左对齐",
    alignment: "left",
    keywords: "align left",
  },
  {
    command: "alignCenter",
    label: "居中对齐",
    alignment: "center",
    keywords: "align center",
  },
  {
    command: "alignRight",
    label: "右对齐",
    alignment: "right",
    keywords: "align right",
  },
];

export function createTableCommands(
  onTable: (command: TableEditCommand, label: string) => void,
  disabled: boolean,
  context?: Pick<MarkdownFormattingContext, "table"> | null,
): readonly AppCommand[] {
  return visibleTableActions(context?.table).map((action) => ({
    id: `table-${action.command}`,
    label: `表格：${action.label}`,
    keywords: `table 行列 单元格 ${action.command} ${action.keywords ?? ""}`,
    shortcut: action.shortcut,
    disabled: disabled || !context?.table[action.command],
    disabledReason: !Object.keys(context?.table ?? {}).length
      ? "先将光标放入表格单元格"
      : action.command === "deleteRow" ||
          action.command === "deleteSelectedRows"
        ? "请选择表格正文行，表头不可删除"
        : action.command === "duplicateRow"
          ? "请选择表格数据行"
          : action.command === "deleteColumn" ||
              action.command === "deleteSelectedColumns"
            ? "表格至少保留一列"
            : action.command === "moveRowUp" || action.command === "moveRowDown"
              ? "请选择可向该方向移动的表格正文行"
              : action.command === "moveColumnLeft" ||
                  action.command === "moveColumnRight"
                ? "当前列已在该方向的边界"
                : action.command === "sortColumnAscending" ||
                    action.command === "sortColumnDescending"
                  ? "请在至少有两行数据的表格中选择表头或数据单元格"
                  : "先将光标放入表格单元格",
    run: () => onTable(action.command, action.label),
  }));
}

export function visibleTableActions(
  availability?: MarkdownFormattingContext["table"],
) {
  return tableActions.filter(
    (action) =>
      !action.selectionOnly || availability?.[action.command] !== undefined,
  );
}
