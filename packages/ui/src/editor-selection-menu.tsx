import { useLayoutEffect, useRef } from "react";
import type {
  SourceSelectionMenuRequest,
  TableEditCommand,
} from "@mdeditor/editor-core";
import {
  isWritingLinkCommand,
  tableActions,
  textFormattingActions,
} from "./editor-toolbar-model.js";
import {
  diagramImageActions,
  formulaCopyActions,
  type DiagramImageAction,
} from "./clipboard-commands.js";

const groups = [
  [
    { id: "copy", label: "复制", shortcut: "Ctrl/⌘ C" },
    { id: "cut", label: "剪切", shortcut: "Ctrl/⌘ X", edit: true },
    { id: "paste", label: "粘贴", shortcut: "Ctrl/⌘ V", edit: true },
    { id: "pastePlain", label: "粘贴为纯文本", edit: true },
    { id: "duplicateBlock", label: "复制段落或块到下方", edit: true },
  ],
  [
    { id: "markdown", label: "复制为 Markdown" },
    { id: "html", label: "复制为 HTML 代码" },
    { id: "plain", label: "复制为纯文本" },
  ],
  textFormattingActions.map((action) => ({
    id: action.command,
    label: action.command === "link" ? "插入链接…" : action.label,
    shortcut: "shortcut" in action ? action.shortcut : undefined,
    edit: true,
  })),
] as const;

const linkItems = [
  { id: "openLink", label: "打开链接" },
  { id: "copyLink", label: "复制链接地址" },
  { id: "editLink", label: "编辑链接…", edit: true },
  { id: "removeLink", label: "移除链接", edit: true },
] as const;

const codeItems = [
  { id: "copyCodeBlock", label: "复制代码块内容" },
  { id: "selectCodeBody", label: "选择代码正文" },
  { id: "indentCodeBlock", label: "自动缩进代码", edit: true },
  { id: "setCodeLanguage", label: "设置代码块语言…", edit: true },
] as const;

const tableClipboardItems = [
  { id: "copy", label: "复制所选单元格", shortcut: "Ctrl/⌘ C" },
  { id: "cut", label: "剪切所选单元格", shortcut: "Ctrl/⌘ X", edit: true },
  { id: "paste", label: "粘贴到选区", shortcut: "Ctrl/⌘ V", edit: true },
  {
    id: "pastePlain",
    label: "粘贴为纯文本",
    shortcut: "Ctrl/⌘ Shift V",
    edit: true,
  },
  { id: "markdown", label: "复制所选为 Markdown" },
  { id: "clearTableSelection", label: "清空所选单元格", edit: true },
] as const;

const tableSelectionItems = [
  { id: "selectTableRow", label: "选中整行" },
  { id: "selectTableColumn", label: "选中整列" },
] as const;

const tableGroups = [
  ["addRowBefore", "addRowAfter", "deleteRow", "deleteSelectedRows"],
  [
    "addColumnBefore",
    "addColumnAfter",
    "deleteColumn",
    "deleteSelectedColumns",
  ],
  ["alignDefault", "alignLeft", "alignCenter", "alignRight"],
].map((commands: readonly string[]) =>
  tableActions.filter(({ command }) => commands.includes(command)),
);

export type EditorSelectionAction =
  | (typeof groups)[number][number]["id"]
  | (typeof linkItems)[number]["id"]
  | (typeof codeItems)[number]["id"]
  | (typeof formulaCopyActions)[number]["id"]
  | DiagramImageAction
  | (typeof tableClipboardItems)[number]["id"]
  | (typeof tableSelectionItems)[number]["id"];

export function EditorSelectionMenu({
  x,
  y,
  readOnly,
  link,
  editableLink,
  hasSelection,
  code,
  hasFormula,
  hasDiagram,
  table,
  onAction,
  onTableAction,
  onClose,
}: {
  readonly x: number;
  readonly y: number;
  readonly readOnly: boolean;
  readonly link: boolean;
  readonly editableLink: boolean;
  readonly hasSelection: boolean;
  readonly code?: SourceSelectionMenuRequest["code"];
  readonly hasFormula: boolean;
  readonly hasDiagram: boolean;
  readonly table?: SourceSelectionMenuRequest["table"];
  readonly onAction: (action: EditorSelectionAction) => void;
  readonly onTableAction: (action: TableEditCommand) => void;
  readonly onClose: (restoreFocus: boolean) => void;
}) {
  const menu = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = menu.current!;
    const bounds = element.getBoundingClientRect();
    const target = table?.cellElement;
    const inset = 8;
    let left = x;
    let top = y;
    for (const cell of [
      table?.selectionRect,
      target?.getBoundingClientRect(),
    ]) {
      if (!cell) continue;
      if (cell.right + inset + bounds.width <= window.innerWidth - inset)
        left = cell.right + inset;
      else if (cell.left - inset - bounds.width >= inset)
        left = cell.left - inset - bounds.width;
      else if (
        cell.bottom + inset + bounds.height <=
        window.innerHeight - inset
      )
        top = cell.bottom + inset;
      else if (cell.top - inset - bounds.height >= inset)
        top = cell.top - inset - bounds.height;
      else continue;
      break;
    }
    element.style.left = `${Math.max(inset, Math.min(left, window.innerWidth - bounds.width - inset))}px`;
    element.style.top = `${Math.max(inset, Math.min(top, window.innerHeight - bounds.height - inset))}px`;
    (
      element.querySelector<HTMLElement>("button:not(:disabled)") ?? element
    ).focus({ preventScroll: true });
    target?.setAttribute("data-table-menu-target", "true");
    const outside = (event: Event) => {
      if (event.target instanceof Node && !element.contains(event.target))
        onClose(false);
    };
    const resized = () => onClose(true);
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside);
    document.addEventListener("scroll", outside, true);
    window.addEventListener("resize", resized);
    return () => {
      target?.removeAttribute("data-table-menu-target");
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("scroll", outside, true);
      window.removeEventListener("resize", resized);
    };
  }, [
    x,
    y,
    link,
    editableLink,
    hasSelection,
    code,
    hasFormula,
    hasDiagram,
    table,
    onClose,
  ]);

  const availableLinkItems = linkItems.filter(({ id }) =>
    id === "editLink" || id === "removeLink" ? editableLink : link,
  );
  const visibleGroups = [
    ...(table?.clearSelection ? [tableClipboardItems] : []),
    ...(table
      ? tableGroups.flatMap((group, index) => [
          ...(index === 2 && table.selectAxis ? [tableSelectionItems] : []),
          group.filter(
            (item) =>
              !item.selectionOnly ||
              table.availability[item.command] !== undefined,
          ),
        ])
      : []),
    ...(hasSelection ? groups : []),
    ...(hasFormula ? [formulaCopyActions] : []),
    ...(hasDiagram ? [diagramImageActions] : []),
    ...(code
      ? [
          codeItems.filter(
            ({ id }) =>
              id === "copyCodeBlock" ||
              id === "selectCodeBody" ||
              (id === "setCodeLanguage" ? code.fenced : code.autoIndent),
          ),
        ]
      : []),
    ...(availableLinkItems.length ? [availableLinkItems] : []),
  ];

  return (
    <div
      ref={menu}
      role="menu"
      aria-label={
        table
          ? "表格操作"
          : hasSelection
            ? "选区操作"
            : hasFormula
              ? "公式操作"
              : hasDiagram
                ? "图表操作"
                : code
                  ? "代码块操作"
                  : "链接操作"
      }
      className={`document-tab-menu editor-selection-menu${table ? " editor-table-menu" : ""}`}
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)
          return;
        if (event.key === "Escape" || event.key === "Tab") {
          event.preventDefault();
          event.stopPropagation();
          onClose(true);
          return;
        }
        const items = [
          ...event.currentTarget.querySelectorAll<HTMLButtonElement>(
            "button:not(:disabled)",
          ),
        ];
        const current = items.indexOf(event.target as HTMLButtonElement);
        const next =
          event.key === "ArrowDown"
            ? (current + 1) % items.length
            : event.key === "ArrowUp"
              ? (current - 1 + items.length) % items.length
              : event.key === "Home"
                ? 0
                : event.key === "End"
                  ? items.length - 1
                  : -1;
        if (next >= 0) {
          event.preventDefault();
          event.stopPropagation();
          items[next]?.focus();
        }
      }}
    >
      {visibleGroups.map((group, index) => (
        <div role="group" key={index}>
          {index > 0 ? <div role="separator" /> : null}
          {group.map((item) => {
            const tableItem = "command" in item;
            return (
              <button
                key={tableItem ? item.command : item.id}
                type="button"
                role="menuitem"
                aria-label={item.label}
                tabIndex={-1}
                disabled={
                  tableItem
                    ? readOnly || !table?.availability[item.command]
                    : readOnly && "edit" in item
                }
                onMouseDown={(event) => {
                  if (
                    !tableItem &&
                    (item.id === "editLink" || isWritingLinkCommand(item.id))
                  )
                    event.preventDefault();
                }}
                onClick={() =>
                  tableItem ? onTableAction(item.command) : onAction(item.id)
                }
              >
                <span>{item.label}</span>
                {"shortcut" in item && item.shortcut ? (
                  <kbd>{item.shortcut}</kbd>
                ) : null}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}
