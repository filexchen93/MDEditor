import {
  linkAddressFromClipboard,
  type ClipboardCopyFormat,
} from "@mdeditor/editor-core";
import type { AppCommand } from "./command-model.js";

export const writingClipboardActions = [
  { id: "cut", label: "剪切", keywords: "cut", shortcut: "Ctrl/⌘ X" },
  { id: "copy", label: "复制", keywords: "copy", shortcut: "Ctrl/⌘ C" },
  { id: "paste", label: "粘贴", keywords: "paste", shortcut: "Ctrl/⌘ V" },
] as const;
export type WritingClipboardAction =
  (typeof writingClipboardActions)[number]["id"];

export const formulaCopyActions = [
  {
    id: "copyFormulaLatex",
    format: "latex",
    label: "复制 LaTeX 源码",
    keywords: "copy formula tex math 复制公式源码",
  },
  {
    id: "copyFormulaMathMl",
    format: "mathml",
    label: "复制为 MathML",
    keywords: "copy formula equation xml MathML 复制公式 Word",
  },
] as const;
export type FormulaCopyFormat = (typeof formulaCopyActions)[number]["format"];

export const diagramImageActions = [
  {
    id: "copyDiagramImage",
    label: "复制图表为图片",
    keywords: "复制流程图 Mermaid PNG copy diagram as image",
  },
  {
    id: "saveDiagramPng",
    label: "另存图表为 PNG…",
    keywords: "导出图表 保存流程图 Mermaid export save diagram PNG",
  },
] as const;
export type DiagramImageAction = (typeof diagramImageActions)[number]["id"];

export const plainTextPasteAction = {
  id: "paste-plain-text",
  label: "粘贴为纯文本",
  keywords: "纯文本粘贴 粘贴源码 无格式粘贴 paste plain text markdown source",
  shortcut: "Ctrl/⌘ Shift V",
} as const;

export const clipboardActions: readonly {
  format: ClipboardCopyFormat;
  label: string;
  keywords: string;
}[] = [
  {
    format: "markdown",
    label: "复制为 Markdown",
    keywords: "复制源码 复制为Markdown copy markdown source",
  },
  {
    format: "html",
    label: "复制为 HTML 代码",
    keywords: "复制网页代码 复制为HTML copy html code semantic",
  },
  {
    format: "plain",
    label: "复制为纯文本",
    keywords: "复制纯文本 无格式复制 复制正文 去格式 copy as plain text",
  },
];
export function createClipboardCommands(
  run: (format: ClipboardCopyFormat) => void,
  disabled: boolean,
  shortcut: string,
): readonly AppCommand[] {
  return clipboardActions.map((action) => ({
    id: `copy-${action.format}`,
    label: `编辑：${action.label}`,
    keywords: action.keywords,
    shortcut: action.format === "markdown" ? shortcut : undefined,
    disabled,
    run: () => run(action.format),
  }));
}

const markdownType = "application/x-mdeditor-markdown";
const webMarkdownType = `web ${markdownType}`;
export const imageExtensionByMime = new Map([
  ["image/avif", "avif"],
  ["image/gif", "gif"],
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
]);

export async function readLinkAddressFromClipboard(
  browser: Navigator,
  desktop: boolean,
  isWorkspaceAddress: (address: string) => boolean,
): Promise<string | null> {
  try {
    if (!browser.clipboard) return null;
    if (!desktop) {
      const permission = await browser.permissions.query({
        name: "clipboard-read" as PermissionName,
      });
      if (permission.state !== "granted") return null;
    }
    return linkAddressFromClipboard(
      await browser.clipboard.readText(),
      isWorkspaceAddress,
    );
  } catch {
    return null;
  }
}

export async function readWritingClipboard(
  clipboard: Clipboard,
): Promise<DataTransfer> {
  const data = new DataTransfer();
  if (typeof clipboard.read !== "function") {
    const plain = await clipboard.readText();
    if (plain) data.setData("text/plain", plain);
    return data;
  }
  const items = await clipboard.read();
  for (const entry of items) {
    const type = entry.types.find((candidate) =>
      imageExtensionByMime.has(candidate),
    );
    if (!type) continue;
    const image = await entry.getType(type);
    data.items.add(new File([image], "", { type }));
  }
  const item = items.find(
    (entry) =>
      entry.types.includes("text/plain") || entry.types.includes("text/html"),
  );
  if (!item) return data;
  for (const type of ["text/plain", "text/html", webMarkdownType]) {
    if (!item.types.includes(type)) continue;
    const value = await (await item.getType(type)).text();
    if (value)
      data.setData(type === webMarkdownType ? markdownType : type, value);
  }
  return data;
}

export function writeWritingClipboard(
  clipboard: Clipboard,
  data: DataTransfer,
): Promise<void> {
  const plain = data.getData("text/plain");
  if (
    typeof clipboard.write !== "function" ||
    typeof ClipboardItem === "undefined"
  )
    return clipboard.writeText(plain);
  const formats: Record<string, Blob> = {
    "text/plain": new Blob([plain], { type: "text/plain" }),
  };
  const html = data.getData("text/html");
  if (html) formats["text/html"] = new Blob([html], { type: "text/html" });
  const markdown = data.getData(markdownType);
  if (markdown && ClipboardItem.supports?.(webMarkdownType))
    formats[webMarkdownType] = new Blob([markdown], { type: markdownType });
  return clipboard.write([new ClipboardItem(formats)]);
}
