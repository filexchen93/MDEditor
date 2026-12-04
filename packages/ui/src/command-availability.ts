import type { AppCommand } from "./command-model.js";

export interface CommandAvailabilityContext {
  readonly busy: boolean;
  readonly recoveryReady: boolean;
  readonly readOnly: boolean;
  readonly nativeAvailable: boolean;
  readonly pdfAvailable: boolean;
  readonly documentSaved: boolean;
  readonly standby: boolean;
}

const nativeCommands = new Set([
  "open",
  "folder",
  "save",
  "saveAs",
  "renameDocument",
  "copyDocumentPath",
  "revealDocument",
  "resolveDocumentConflict",
  "export-docx",
]);
const writeCommands = new Set([
  "undo",
  "redo",
  "save",
  "renameDocument",
  "resizeTable",
  "codeLanguage",
  "cut",
  "paste",
  "paste-plain-text",
]);

/** Describe existing disabled state; never decide whether a command may run. */
export function describeUnavailableCommand(
  command: Pick<AppCommand, "id" | "disabled" | "disabledReason">,
  context: CommandAvailabilityContext,
): string | undefined {
  if (!command.disabled) return undefined;
  if (!context.recoveryReady) return "正在恢复文档，请稍候";
  if (context.busy) return "正在处理操作，请稍候";
  if (
    context.readOnly &&
    (writeCommands.has(command.id) ||
      command.id.startsWith("table-") ||
      (command.id.startsWith("format-") &&
        command.id !== "format-footnoteNavigate"))
  )
    return "当前文档只读";
  if (!context.nativeAvailable && nativeCommands.has(command.id))
    return "请在桌面版使用此命令";
  if (command.id === "export-pdf" && !context.pdfAvailable)
    return "当前环境不支持直接导出 PDF，请使用打印 / PDF";
  if (
    !context.documentSaved &&
    ["renameDocument", "copyDocumentPath", "revealDocument"].includes(
      command.id,
    )
  )
    return "请先保存当前文档";
  if (
    context.standby &&
    [
      "cut",
      "copy",
      "paste",
      "copy-markdown",
      "copy-html",
      "copy-plain",
      "paste-plain-text",
    ].includes(command.id)
  )
    return "请先打开或新建文档";
  switch (command.id) {
    case "format-promoteHeading":
      return "先选择可提升的标题（H2–H6）";
    case "format-demoteHeading":
      return "先选择可降低的标题（H1–H5）";
    case "undo":
      return "没有可撤销的操作";
    case "redo":
      return "没有可重做的操作";
    case "codeLanguage":
      return "先将光标放入围栏代码块";
    case "resizeTable":
      return "先将光标放入表格单元格";
    case "format-indentList":
      return command.disabledReason ?? "先将光标放入有前一同级项的列表正文";
    case "format-outdentList":
      return command.disabledReason ?? "先将光标放入嵌套列表正文";
    case "format-hardBreak":
      return "先将光标放入正文、标题或表格单元格文字中";
    case "format-taskComplete":
    case "format-taskIncomplete":
      return "先选择需要改变完成状态的任务正文";
    case "resolveDocumentConflict":
      return "当前文档没有待处理的外部修改";
    default:
      return command.disabledReason ?? "当前命令不可用";
  }
}
