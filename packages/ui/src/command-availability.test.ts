import { describe, expect, it } from "vitest";
import {
  describeUnavailableCommand,
  type CommandAvailabilityContext,
} from "./command-availability.js";

const ready: CommandAvailabilityContext = {
  busy: false,
  recoveryReady: true,
  readOnly: false,
  nativeAvailable: true,
  pdfAvailable: true,
  documentSaved: true,
  standby: false,
};
const reason = (
  id: string,
  context: Partial<CommandAvailabilityContext> = {},
  disabled = true,
) => describeUnavailableCommand({ id, disabled }, { ...ready, ...context });

describe("unavailable command explanations", () => {
  it.each([
    "undo",
    "redo",
    "save",
    "saveAs",
    "format-bold",
    "format-footnoteNavigate",
    "resizeTable",
    "codeLanguage",
    "export-pdf",
    "copy-markdown",
  ])(
    "%s remains available when the owning command marks it available",
    (id) => {
      expect(
        reason(
          id,
          {
            busy: true,
            recoveryReady: false,
            readOnly: true,
            nativeAvailable: false,
            pdfAvailable: false,
            documentSaved: false,
            standby: true,
          },
          false,
        ),
      ).toBeUndefined();
    },
  );
  it.each([
    "save",
    "format-bold",
    "codeLanguage",
    "copy-html",
    "new",
    "export-pdf",
  ])("%s reports recovery and then busy before secondary causes", (id) => {
    expect(
      reason(id, {
        recoveryReady: false,
        busy: true,
        readOnly: true,
        nativeAvailable: false,
      }),
    ).toBe("正在恢复文档，请稍候");
    expect(
      reason(id, { busy: true, readOnly: true, nativeAvailable: false }),
    ).toBe("正在处理操作，请稍候");
  });
  it.each([
    "undo",
    "redo",
    "save",
    "renameDocument",
    "codeLanguage",
    "resizeTable",
    "format-bold",
    "format-documentInfo",
    "format-indentList",
  ])(
    "%s identifies readonly protection instead of suggesting a different cursor position",
    (id) => {
      expect(reason(id, { readOnly: true, documentSaved: false })).toBe(
        "当前文档只读",
      );
    },
  );
  it.each([
    "open",
    "folder",
    "save",
    "saveAs",
    "renameDocument",
    "copyDocumentPath",
    "revealDocument",
    "resolveDocumentConflict",
    "export-docx",
  ])("%s identifies the desktop requirement", (id) => {
    expect(reason(id, { nativeAvailable: false, documentSaved: false })).toBe(
      "请在桌面版使用此命令",
    );
  });
  it.each(["renameDocument", "copyDocumentPath", "revealDocument"])(
    "%s requests saving when the desktop adapter is already available",
    (id) => {
      expect(reason(id, { documentSaved: false })).toBe("请先保存当前文档");
    },
  );
  it.each([
    ["undo", "没有可撤销的操作"],
    ["redo", "没有可重做的操作"],
    ["codeLanguage", "先将光标放入围栏代码块"],
    ["resizeTable", "先将光标放入表格单元格"],
    ["format-indentList", "先将光标放入有前一同级项的列表正文"],
    ["format-outdentList", "先将光标放入嵌套列表正文"],
    ["format-hardBreak", "先将光标放入正文、标题或表格单元格文字中"],
    ["resolveDocumentConflict", "当前文档没有待处理的外部修改"],
  ])("%s gives a concrete next step or current state", (id, expected) => {
    expect(reason(id)).toBe(expected);
  });
  it("distinguishes a missing document from an empty editable document", () => {
    expect(reason("copy-markdown", { standby: true })).toBe(
      "请先打开或新建文档",
    );
    expect(reason("copy-html", { standby: true })).toBe("请先打开或新建文档");
    expect(reason("copy-markdown", {}, false)).toBeUndefined();
  });
  it("offers printing when direct PDF is unsupported without disabling other export commands", () => {
    expect(reason("export-pdf", { pdfAvailable: false })).toBe(
      "当前环境不支持直接导出 PDF，请使用打印 / PDF",
    );
    expect(reason("print", { pdfAvailable: false }, false)).toBeUndefined();
    expect(
      reason("export-html", { nativeAvailable: false }, false),
    ).toBeUndefined();
  });
  it("keeps readonly navigation and Save As availability owned by the existing commands", () => {
    expect(
      reason("format-footnoteNavigate", { readOnly: true }, false),
    ).toBeUndefined();
    expect(reason("saveAs", { readOnly: true }, false)).toBeUndefined();
  });
});
