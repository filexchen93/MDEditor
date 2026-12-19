import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type RefObject,
  type SyntheticEvent,
} from "react";
import type {
  MarkdownFormattingContext,
  EditorHistoryState,
  TableEditCommand,
  ClipboardCopyFormat,
} from "@mdeditor/editor-core";
import type { AppCommand } from "./command-model.js";

import {
  formattingActions,
  toolbarActionsFor,
  visibleTableActions,
  getFormatShortcut,
  getIndentAction,
  isHeadingAdjustmentAvailable,
  isWritingLinkCommand,
  linkToolbarActions,
  inlineMathUnavailableReason,
  tableFromTextUnavailableReason,
  linkUnavailableReason,
  removeLinkUnavailableReason,
  pinnableToolbarActions,
  tableActions,
  type ToolbarAction,
  type WritingFormatCommand,
  type WritingLinkCommand,
  type WritingToolbarCommand,
} from "./editor-toolbar-model.js";
import {
  clipboardActions,
  diagramImageActions,
  type DiagramImageAction,
  formulaCopyActions,
  type FormulaCopyFormat,
  plainTextPasteAction,
} from "./clipboard-commands.js";
import { writingShortcutLabels } from "./format-shortcuts.js";
import {
  headingNavigationActions,
  nextWritingFontSize,
  writingFontActions,
  writingFontShortcut,
  writingSpacingFields,
  writingSpacingPresets,
  writingViewActions,
  writingWhitespaceActions,
  writingWidthPresets,
  resolveWritingWidth,
  type WritingViewMode,
  type WritingSpacing,
  type WritingSpacingField,
  type WritingSpacingSettings,
  type WritingWhitespaceMode,
  type WritingWidth,
  type WritingFontAction,
} from "./writing-view-commands.js";
import type { AppSettings } from "./settings.js";

interface Props {
  readonly toolbarRef: RefObject<HTMLDivElement | null>;
  readonly quickCommands: readonly WritingToolbarCommand[];
  readonly position: AppSettings["toolbarPosition"];
  readonly onTogglePosition: () => void;
  readonly linkActionsAvailable: boolean;
  readonly editableLinkAvailable: boolean;
  readonly onEditLink: () => void;
  readonly onImageProperties: () => void;
  readonly onFinishMathBlock: () => void;
  readonly onEditFormula: () => void;
  readonly onEditDiagram: () => void;
  readonly onDiagramImage: (action: DiagramImageAction) => void;
  readonly onLinkAction: (
    command: WritingLinkCommand,
    control: HTMLButtonElement,
  ) => void;
  readonly onCustomize: () => void;
  readonly reservedShortcuts?: readonly string[];
  readonly copyDisabled: boolean;
  readonly copyShortcut: string;
  readonly onCopyFormat: (format: ClipboardCopyFormat) => void;
  readonly onCopyFormula: (format: FormulaCopyFormat) => void;
  readonly onPastePlainText: () => void;
  readonly disabled: boolean;
  readonly navigationDisabled?: boolean;
  readonly context: MarkdownFormattingContext | null;
  readonly history: EditorHistoryState | null;
  readonly commands: readonly AppCommand[];
  readonly onHistory: (command: "undo" | "redo") => void;
  readonly outlineOpen: boolean;
  readonly focusMode: boolean;
  readonly typewriterMode: boolean;
  readonly codeLineNumbers: boolean;
  readonly writingWidth: WritingWidth;
  readonly writingSpacing: WritingSpacingSettings;
  readonly onWritingSpacing: (
    field: WritingSpacingField,
    spacing: WritingSpacing,
  ) => void;
  readonly onWritingWidth: (width: WritingWidth) => void;
  readonly fontSize: number;
  readonly onAdjustWritingFont: (action: WritingFontAction) => void;
  readonly onFocusPreview?: () => void;
  readonly onReturnFromLink?: () => void;
  readonly onGoForwardToLink?: () => void;
  readonly onFormat: (command: WritingFormatCommand) => void;
  readonly onOutline: () => void;
  readonly whitespace: Readonly<Record<WritingWhitespaceMode, boolean>>;
  readonly fullscreen: {
    readonly active: boolean;
    readonly changing: boolean;
    readonly shortcut: string;
    readonly onToggle: () => Promise<void>;
  } | null;
  readonly onToggleWritingView: (
    mode: WritingViewMode | WritingWhitespaceMode,
  ) => void;
  readonly headingNavigationDisabled: boolean;
  readonly onNavigateHeading: (direction: -1 | 1) => void;
  readonly onTable: (command: TableEditCommand, label: string) => void;
  readonly onTableResize: () => void;
  readonly onCodeLanguage: () => void;
  readonly onReturnToEditor: () => void;
  readonly onEdit: (
    command:
      | "selectLine"
      | "selectScope"
      | "selectSection"
      | "deleteWord"
      | "deleteBlock"
      | "deleteStyleScope"
      | "deleteSentenceOrLine"
      | "duplicateBlock"
      | "duplicateListItems"
      | "moveBlockUp"
      | "moveBlockDown"
      | "moveListItemUp"
      | "moveListItemDown"
      | "moveSectionUp"
      | "moveSectionDown",
  ) => void;
}

type ContextualTool =
  | "code"
  | "table-tools"
  | "link-tools"
  | "image-tools"
  | "math-tools"
  | "formula-tools"
  | "diagram-tools"
  | "alert-tools"
  | "list-tools";
type ToolbarFocus =
  | "outline"
  | "paragraph"
  | ContextualTool
  | "more"
  | "undo"
  | "redo"
  | WritingToolbarCommand;

const codeTools = [
  ["select-code-body", "选择代码正文"],
  ["copy-code-block", "复制代码块内容"],
  ["auto-indent-code-block", "自动缩进代码"],
  ["codeLanguage", "设置代码块语言…"],
] as const;
const indentActions = formattingActions.filter(
  ({ command }) => command === "indentList" || command === "outdentList",
);
const taskActions = formattingActions.filter(
  ({ command }) => command === "taskComplete" || command === "taskIncomplete",
);
const firstPinnedIndex = 4;
const quickTableCommands: readonly TableEditCommand[] = [
  "addRowAfter",
  "addColumnAfter",
  "addRowBefore",
  "addColumnBefore",
];
const formatTableSourceAction = tableActions.find(
  ({ command }) => command === "formatTableSource",
)!;

function revealPanelControl(panel: HTMLElement, control: HTMLElement) {
  const top = panel.getBoundingClientRect().top + panel.clientTop;
  const bottom = top + panel.clientHeight;
  const bounds = control.getBoundingClientRect();
  if (bounds.top < top) panel.scrollTop += bounds.top - top;
  else if (bounds.bottom > bottom) panel.scrollTop += bounds.bottom - bottom;
}

function fitToolbarPanel(menu: HTMLDetailsElement): HTMLElement | null {
  const panel = menu.querySelector<HTMLElement>(
    ":scope > .paragraph-panel, :scope > .format-panel",
  );
  if (!panel) return null;
  const anchor = menu.getBoundingClientRect();
  const gutter = 8;
  const gapAndGutter = 8 + gutter;
  const workspace = menu
    .closest('.editor-toolbar[data-position="bottom"]')
    ?.parentElement?.getBoundingClientRect();
  const above = anchor.top - Math.max(0, workspace?.top ?? 0) - gapAndGutter;
  const below =
    Math.min(window.innerHeight, workspace?.bottom ?? window.innerHeight) -
    anchor.bottom -
    gapAndGutter;
  const horizontalRoom = panel.classList.contains("paragraph-panel")
    ? document.documentElement.clientWidth - anchor.left
    : anchor.right;
  panel.style.maxWidth = `${Math.max(0, Math.floor(horizontalRoom - gutter))}px`;
  const openAbove = above > below && below < panel.scrollHeight + 2;
  menu.toggleAttribute("data-panel-above", openAbove);
  panel.style.setProperty(
    "--toolbar-panel-room",
    `${Math.max(0, Math.floor(openAbove ? above : below))}px`,
  );
  const focused = document.activeElement;
  if (focused instanceof HTMLElement && panel.contains(focused))
    revealPanelControl(panel, focused);
  return panel;
}

export function EditorToolbar({ toolbarRef, ...props }: Props) {
  const [visibleCount, setVisibleCount] = useState(0);
  const [historyVisible, setHistoryVisible] = useState(false);
  const [focusedControl, setFocusedControl] = useState<ToolbarFocus>("outline");
  const imageAvailable = !props.copyDisabled && Boolean(props.context?.image);
  const pinnedActions = useMemo(
    () => toolbarActionsFor(props.quickCommands),
    [props.quickCommands],
  );
  const tableAvailable =
    !props.disabled &&
    (props.context?.tableResize ||
      Object.values(props.context?.table ?? {}).some(Boolean));
  const hasTaskActions = Boolean(
    props.context?.taskStatus?.complete ||
    props.context?.taskStatus?.incomplete,
  );
  const listItems = props.context?.listItems;
  const listAvailable =
    !props.disabled &&
    Boolean(
      listItems ||
      hasTaskActions ||
      props.context?.list?.indent ||
      props.context?.list?.outdent,
    );
  const linkMenuActions = linkToolbarActions.filter(
    (action) =>
      !pinnedActions.some((pinned) => pinned.command === action.command),
  );
  const linkToolsAvailable =
    props.editableLinkAvailable ||
    linkMenuActions.some(({ command }) => !unavailableLinkAction(command));
  const formulaAvailable = !props.disabled && props.context?.formula === true;
  const contextualTool: ContextualTool | null = props.copyDisabled
    ? null
    : imageAvailable
      ? "image-tools"
      : !props.disabled && props.context?.mathBlock
        ? "math-tools"
        : linkToolsAvailable
          ? "link-tools"
          : tableAvailable
            ? "table-tools"
            : formulaAvailable
              ? "formula-tools"
              : !props.disabled && props.context?.diagram
                ? "diagram-tools"
                : props.context?.codeBlock
                  ? "code"
                  : listAvailable
                    ? "list-tools"
                    : !props.disabled && props.context?.alert
                      ? "alert-tools"
                      : null;
  const showFormulaEdit =
    contextualTool === "formula-tools" ||
    (contextualTool === "math-tools" && formulaAvailable);
  const contextualFormat =
    contextualTool === "image-tools"
      ? "image"
      : contextualTool === "alert-tools"
        ? "alert"
        : null;
  const quickActions = useMemo(
    () =>
      contextualFormat
        ? pinnedActions.filter((action) => action.command !== contextualFormat)
        : pinnedActions,
    [contextualFormat, pinnedActions],
  );
  const visible = quickActions.slice(0, visibleCount);
  const commonOverflow = quickActions.slice(visibleCount);
  function unavailableLinkAction(command: WritingLinkCommand) {
    return command === "removeLink"
      ? props.editableLinkAvailable
        ? undefined
        : removeLinkUnavailableReason
      : props.linkActionsAvailable
        ? undefined
        : linkUnavailableReason;
  }
  function formatControlState(action: ToolbarAction) {
    const { command, group } = action;
    const { context } = props;
    const link = isWritingLinkCommand(command);
    const indent = getIndentAction(action, context);
    let unavailableReason: string | undefined;
    if (link) unavailableReason = unavailableLinkAction(command);
    else if (!isHeadingAdjustmentAvailable(command, context))
      unavailableReason =
        command === "promoteHeading"
          ? "先选择可提升的标题（H2–H6）"
          : "先选择可降低的标题（H1–H5）";
    else if (
      (command === "taskComplete" && !context?.taskStatus?.complete) ||
      (command === "taskIncomplete" && !context?.taskStatus?.incomplete)
    )
      unavailableReason = "先选择需要改变完成状态的任务正文";
    else if (indent) unavailableReason = indent.unavailableReason;
    else if (command === "hardBreak" && !context?.hardBreak)
      unavailableReason = "先将光标放入正文、标题或表格单元格文字中";
    else if (command === "inlineMath" && !context?.inlineMath)
      unavailableReason = inlineMathUnavailableReason;
    else if (command === "tableFromText" && !context?.tableFromText)
      unavailableReason = tableFromTextUnavailableReason;
    const disabled =
      unavailableReason !== undefined ||
      (!link &&
        (group === "定位"
          ? (props.navigationDisabled ?? props.disabled)
          : props.disabled));
    return { indent, unavailableReason, disabled };
  }
  function historyControlDisabled(command: "undo" | "redo") {
    return (
      props.disabled ||
      !props.history?.[command === "undo" ? "canUndo" : "canRedo"]
    );
  }

  const focusedAction = visible.find(
    (action) => action.command === focusedControl,
  );
  let tabStop: ToolbarFocus = "more";
  if (focusedControl === "undo" || focusedControl === "redo") {
    if (historyVisible && !historyControlDisabled(focusedControl))
      tabStop = focusedControl;
  } else if (focusedControl === "outline") tabStop = "outline";
  else if (focusedControl === "paragraph")
    tabStop = props.disabled ? "outline" : "paragraph";
  else if (focusedControl === "formula-tools")
    tabStop = showFormulaEdit ? "formula-tools" : "more";
  else if (
    focusedControl === "code" ||
    focusedControl === "table-tools" ||
    focusedControl === "link-tools" ||
    focusedControl === "image-tools" ||
    focusedControl === "math-tools" ||
    focusedControl === "diagram-tools" ||
    focusedControl === "alert-tools" ||
    focusedControl === "list-tools"
  )
    tabStop = focusedControl === contextualTool ? focusedControl : "more";
  else if (focusedAction)
    tabStop = formatControlState(focusedAction).disabled
      ? "outline"
      : focusedControl;
  const overflow = pinnableToolbarActions.filter(
    (action) =>
      action.command !== contextualFormat &&
      !quickActions.some((item) => item.command === action.command),
  );
  const heading = props.context?.heading ?? 0;
  const paragraphLabel =
    heading === "mixed"
      ? "混合段落"
      : heading === 0
        ? "正文"
        : `标题 ${heading}`;

  useEffect(() => {
    const toolbar = toolbarRef.current;
    if (!toolbar) return;
    for (const summary of toolbar.querySelectorAll<HTMLElement>(
      'summary[aria-disabled="true"]',
    )) {
      const menu = summary.parentElement;
      const hadFocus = menu?.contains(document.activeElement);
      if (menu instanceof HTMLDetailsElement) menu.open = false;
      if (hadFocus) {
        toolbar.querySelector<HTMLElement>(".format-menu > summary")?.focus();
      }
    }
  }, [props.disabled, tableAvailable, toolbarRef]);

  useLayoutEffect(() => {
    const toolbar = toolbarRef.current;
    toolbar
      ?.querySelectorAll<HTMLElement>(":scope > [data-toolbar-context][hidden]")
      .forEach((menu) => {
        const active = document.activeElement;
        if (
          menu.contains(active) ||
          (focusedControl === menu.dataset.toolbarContext &&
            active === document.body)
        )
          toolbar.querySelector<HTMLElement>(".format-menu > summary")?.focus();
        if (menu instanceof HTMLDetailsElement) menu.open = false;
      });
  }, [contextualTool, focusedControl, toolbarRef]);

  useLayoutEffect(() => {
    const toolbar = toolbarRef.current;
    if (!toolbar) return;
    const measure = () => {
      const outline = toolbar.querySelector<HTMLElement>(
        '[data-toolbar-index="0"]',
      );
      const paragraph = toolbar.querySelector<HTMLElement>(
        ".paragraph-menu > summary",
      );
      const more = toolbar.querySelector<HTMLElement>(".format-menu > summary");
      const contextControls = toolbar.querySelectorAll<HTMLElement>(
        ":scope > button[data-toolbar-context]:not([hidden]), :scope > details[data-toolbar-context]:not([hidden]) > summary",
      );
      if (!outline || !paragraph || !more) return;
      const style = getComputedStyle(toolbar);
      const buttonStyle = getComputedStyle(outline);
      const context = document.createElement("canvas").getContext("2d");
      if (!context) return;
      context.font = buttonStyle.font;
      const gap = Number.parseFloat(style.columnGap) || 0;
      const extra =
        Number.parseFloat(buttonStyle.paddingLeft) +
        Number.parseFloat(buttonStyle.paddingRight) +
        2;
      const showHistory = toolbar.clientWidth >= 480;
      let available =
        toolbar.clientWidth -
        Number.parseFloat(style.paddingLeft) -
        Number.parseFloat(style.paddingRight) -
        outline.offsetWidth -
        paragraph.offsetWidth -
        more.offsetWidth -
        gap * 3 -
        Array.from(contextControls).reduce(
          (width, control) => width + control.offsetWidth + gap,
          0,
        ) -
        4 -
        (showHistory ? (32 + gap) * 2 : 0);
      let count = 0;
      for (const action of quickActions) {
        const width =
          Math.ceil(context.measureText(action.label).width) +
          extra +
          gap +
          2 +
          (count > 0 && quickActions[count - 1]?.group !== action.group
            ? 6
            : 0);
        if (available < width) break;
        available -= width;
        count++;
      }
      const focused = document.activeElement;
      if (
        focused instanceof HTMLElement &&
        toolbar.contains(focused) &&
        focused.tagName === "BUTTON" &&
        ((focused.parentElement === toolbar &&
          (Number(focused.dataset.toolbarIndex) >= count + firstPinnedIndex ||
            (!showHistory && focused.hasAttribute("data-history-command")))) ||
          (focused.closest(".format-menu") &&
            ((showHistory && focused.hasAttribute("data-history-command")) ||
              quickActions
                .slice(0, count)
                .some(
                  (action) => action.command === focused.dataset.formatCommand,
                ))))
      ) {
        setFocusedControl("more");
        more.focus();
      }
      setVisibleCount(count);
      setHistoryVisible(showHistory);
    };
    const fitOpenPanels = () => {
      toolbar
        .querySelectorAll<HTMLDetailsElement>(":scope > details[open]")
        .forEach(fitToolbarPanel);
    };
    const fitWhileScrolling = (event: Event) => {
      if (event.target === document) fitOpenPanels();
    };
    let frame: number | null = null;
    const measureAndFit = () => {
      if (frame !== null) window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
        frame = null;
        measure();
        fitOpenPanels();
      });
    };
    const observer = new ResizeObserver(measureAndFit);
    observer.observe(toolbar);
    const workspace = toolbar.closest(".workspace");
    if (workspace) observer.observe(workspace);
    window.addEventListener("resize", measureAndFit);
    window.addEventListener("scroll", fitWhileScrolling, true);
    measure();
    let active = true;
    void document.fonts.ready.then(() => {
      if (active) measure();
    });
    return () => {
      active = false;
      if (frame !== null) window.cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", measureAndFit);
      window.removeEventListener("scroll", fitWhileScrolling, true);
    };
  }, [
    quickActions,
    props.position,
    contextualTool,
    showFormulaEdit,
    toolbarRef,
  ]);

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const target = event.target;
    if (event.key === "Escape" && target instanceof HTMLElement) {
      event.preventDefault();
      event.stopPropagation();
      const menu = target.closest<HTMLDetailsElement>("details[open]");
      if (menu && event.currentTarget.contains(menu)) {
        menu.open = false;
        menu.querySelector<HTMLElement>(":scope > summary")?.focus();
      } else {
        event.currentTarget
          .querySelectorAll<HTMLDetailsElement>("details[open]")
          .forEach((open) => {
            open.open = false;
          });
        props.onReturnToEditor();
      }
      return;
    }
    if (
      !(target instanceof HTMLElement) ||
      !target.hasAttribute("data-toolbar-index")
    )
      return;
    const controls = Array.from(
      event.currentTarget.querySelectorAll<HTMLElement>(
        '[data-toolbar-index]:not(:disabled):not([aria-disabled="true"])',
      ),
    );
    const position = Number(target.dataset.toolbarIndex);
    let next: HTMLElement | undefined;
    if (event.key === "Home") next = controls[0];
    else if (event.key === "End") next = controls.at(-1);
    else if (event.key === "ArrowLeft")
      next =
        controls
          .slice()
          .reverse()
          .find((control) => Number(control.dataset.toolbarIndex) < position) ??
        controls.at(-1);
    else if (event.key === "ArrowRight")
      next =
        controls.find(
          (control) => Number(control.dataset.toolbarIndex) > position,
        ) ?? controls[0];
    else return;
    event.preventDefault();
    next?.focus();
  }

  function handleMenuKeyDown(event: KeyboardEvent<HTMLDetailsElement>) {
    const menu = event.currentTarget;
    if (
      event.target instanceof HTMLElement &&
      event.target.closest("details") !== menu
    )
      return;
    const summary = menu.querySelector<HTMLElement>(":scope > summary");
    if (summary?.getAttribute("aria-disabled") === "true") {
      if (["Enter", " ", "ArrowDown", "ArrowUp"].includes(event.key)) {
        event.preventDefault();
        event.stopPropagation();
      }
      return;
    }
    if (event.key === "Escape" && menu.open) {
      event.preventDefault();
      event.stopPropagation();
      menu.open = false;
      summary?.focus();
      return;
    }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    if (
      event.target === summary &&
      !["ArrowDown", "ArrowUp"].includes(event.key)
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    menu.open = true;
    const panel =
      fitToolbarPanel(menu) ?? menu.closest<HTMLElement>(".format-panel");
    const buttons = Array.from(
      menu.querySelectorAll<HTMLElement>(
        'button:not(:disabled), details > summary:not([aria-disabled="true"])',
      ),
    ).filter((button) => {
      const closed = button.closest("details:not([open])");
      return (
        button !== summary &&
        button.getClientRects().length > 0 &&
        (!closed || closed.querySelector(":scope > summary") === button)
      );
    });
    const index = buttons.findIndex((button) => button === event.target);
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End" || (index < 0 && event.key === "ArrowUp")
          ? buttons.length - 1
          : event.key === "ArrowUp"
            ? (index - 1 + buttons.length) % buttons.length
            : (index + 1) % buttons.length;
    const control = buttons[next];
    if (!control) return;
    control.focus({ preventScroll: true });
    if (panel) revealPanelControl(panel, control);
  }

  function handleToggle(event: SyntheticEvent<HTMLDetailsElement>) {
    const menu = event.currentTarget;
    if (!menu.open) return;
    if (
      menu.querySelector(":scope > summary")?.getAttribute("aria-disabled") ===
      "true"
    ) {
      menu.open = false;
      return;
    }
    toolbarRef.current
      ?.querySelectorAll<HTMLDetailsElement>(":scope > details[open]")
      .forEach((other) => {
        if (other !== menu) other.open = false;
      });
    fitToolbarPanel(menu);
  }

  function handleSummaryClick(event: SyntheticEvent<HTMLElement>) {
    if (event.currentTarget.getAttribute("aria-disabled") === "true")
      event.preventDefault();
  }

  function handleMenuBlur(event: FocusEvent<HTMLDetailsElement>) {
    const menu = event.currentTarget;
    if (!menu.contains(event.relatedTarget)) menu.open = false;
  }

  function tableEditButton(
    action: (typeof tableActions)[number],
    close: boolean,
  ) {
    return (
      <button
        key={action.command}
        type="button"
        aria-label={action.label}
        aria-pressed={
          action.alignment
            ? props.context?.tableAlignment?.pressed[action.alignment]
            : undefined
        }
        disabled={props.disabled || !props.context?.table[action.command]}
        title={
          action.shortcut ? `${action.label}（${action.shortcut}）` : undefined
        }
        onMouseDown={(event) => event.preventDefault()}
        onClick={(event) => {
          if (close) {
            const menu = event.currentTarget.closest("details");
            if (menu) menu.open = false;
          }
          props.onTable(action.command, action.label);
        }}
      >
        <span>{action.label}</span>
        {action.shortcut ? <kbd>{action.shortcut}</kbd> : null}
      </button>
    );
  }

  function tableResizeButton() {
    return (
      <button
        type="button"
        disabled={props.disabled || !props.context?.tableResize}
        onMouseDown={(event) => event.preventDefault()}
        onClick={(event) => {
          const menu = event.currentTarget.closest("details");
          const more = menu?.closest<HTMLDetailsElement>("details.format-menu");
          if (menu) menu.open = false;
          if (more) more.open = false;
          props.onTableResize();
        }}
      >
        调整行列尺寸…
      </button>
    );
  }

  function openFullTableTools() {
    const more =
      toolbarRef.current?.querySelector<HTMLDetailsElement>(".format-menu");
    const menu = more?.querySelector<HTMLDetailsElement>(".table-tools");
    const summary = menu?.querySelector("summary");
    if (!more || !menu || !summary || !tableAvailable) return;
    more.open = true;
    menu.open = true;
    const panel = fitToolbarPanel(more);
    summary.focus({ preventScroll: true });
    if (panel) revealPanelControl(panel, summary);
  }

  function formatButton(
    action: ToolbarAction,
    index?: number,
    startsGroup = false,
    identifyFormat = true,
  ) {
    const { command } = action;
    const linkAction = isWritingLinkCommand(command);
    const { indent, unavailableReason, disabled } = formatControlState(action);
    const title = indent?.title ?? action.title;
    const shortcut = indent
      ? indent.shortcut
      : getFormatShortcut(action, props.reservedShortcuts);
    const activity =
      linkAction ||
      command === "alert" ||
      command === "documentInfo" ||
      command === "textSnippets" ||
      command === "writingSymbols"
        ? undefined
        : props.context?.active[command];
    return (
      <button
        key={action.command}
        type="button"
        aria-label={title}
        aria-description={unavailableReason}
        title={
          unavailableReason ??
          (shortcut ? `${action.label}（${shortcut}）` : title)
        }
        aria-pressed={activity}
        disabled={disabled}
        data-format-command={identifyFormat ? action.command : undefined}
        data-format-group={action.group}
        data-format-group-start={startsGroup || undefined}
        data-toolbar-index={index}
        tabIndex={
          index === undefined ? undefined : tabStop === action.command ? 0 : -1
        }
        onFocus={
          index === undefined
            ? undefined
            : () => setFocusedControl(action.command)
        }
        onMouseDown={(event) => event.preventDefault()}
        onClick={(event) => {
          const menu =
            event.currentTarget.closest<HTMLDetailsElement>("details");
          if (menu) menu.open = false;
          if (linkAction) props.onLinkAction(command, event.currentTarget);
          else props.onFormat(command);
        }}
      >
        <span>
          {index === undefined ? (indent?.label ?? action.label) : action.label}
        </span>
        {index === undefined && shortcut ? <kbd>{shortcut}</kbd> : null}
      </button>
    );
  }

  function codeToolButtons(includeLanguage: boolean) {
    return codeTools.map(([id, label]) => {
      if (id === "codeLanguage" && !includeLanguage) return null;
      const action = props.commands.find((command) => command.id === id);
      if (!action) return null;
      return (
        <button
          key={id}
          type="button"
          disabled={action.disabled}
          title={action.disabledReason}
          aria-description={action.disabledReason}
          onMouseDown={(event) => event.preventDefault()}
          onClick={(event) => {
            const menu = event.currentTarget.closest("details");
            if (menu) menu.open = false;
            action.run();
          }}
        >
          {label}
        </button>
      );
    });
  }

  function historyButton(command: "undo" | "redo", index?: number) {
    const label = command === "undo" ? "撤销" : "重做";
    const shortcut = command === "undo" ? "Ctrl/⌘ Z" : "Ctrl/⌘ Shift Z";
    return (
      <button
        key={command}
        type="button"
        className={index === undefined ? undefined : "toolbar-history-button"}
        aria-label={label}
        title={`${label}（${shortcut}）`}
        disabled={historyControlDisabled(command)}
        data-history-command={command}
        data-toolbar-index={index}
        tabIndex={
          index === undefined ? undefined : tabStop === command ? 0 : -1
        }
        onFocus={
          index === undefined ? undefined : () => setFocusedControl(command)
        }
        onMouseDown={(event) => event.preventDefault()}
        onClick={(event) => {
          const menu =
            event.currentTarget.closest<HTMLDetailsElement>("details");
          if (menu) menu.open = false;
          props.onHistory(command);
        }}
      >
        {index === undefined ? (
          <>
            <span>{label}</span>
            <kbd>{shortcut}</kbd>
          </>
        ) : (
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <g
              transform={
                command === "redo" ? "translate(24 0) scale(-1 1)" : undefined
              }
            >
              <path d="m9 4-5 5 5 5M4 9h10a6 6 0 0 1 0 12h-2" />
            </g>
          </svg>
        )}
      </button>
    );
  }

  function editLinkButton() {
    return (
      <button
        type="button"
        onMouseDown={(event) => event.preventDefault()}
        onClick={(event) => {
          const menu = event.currentTarget.closest("details");
          if (menu) menu.open = false;
          props.onEditLink();
        }}
      >
        编辑链接…
      </button>
    );
  }

  return (
    <div
      ref={toolbarRef}
      className="editor-toolbar"
      data-position={props.position}
      data-block-formula-tools={
        contextualTool === "math-tools" && showFormulaEdit ? "" : undefined
      }
      role="toolbar"
      aria-label="Markdown 格式与插入工具"
      aria-keyshortcuts="F10"
      aria-description="F10 从编辑区进入工具栏。左右方向键切换工具，Home / End 到首尾。Esc 关闭菜单或返回编辑器。"
      onKeyDown={handleKeyDown}
    >
      {historyVisible
        ? [historyButton("undo", -2), historyButton("redo", -1)]
        : null}
      <button
        type="button"
        aria-pressed={props.outlineOpen}
        data-toolbar-index="0"
        tabIndex={tabStop === "outline" ? 0 : -1}
        onFocus={() => setFocusedControl("outline")}
        onClick={props.onOutline}
      >
        大纲
      </button>
      <details
        className="paragraph-menu"
        onToggle={handleToggle}
        onKeyDown={handleMenuKeyDown}
        onBlur={handleMenuBlur}
      >
        <summary
          aria-label={`段落格式：${paragraphLabel}`}
          aria-disabled={props.disabled}
          title={props.disabled ? "当前文档只读" : undefined}
          data-toolbar-index="1"
          tabIndex={tabStop === "paragraph" ? 0 : -1}
          onFocus={() => setFocusedControl("paragraph")}
          onMouseDown={handleSummaryClick}
          onClick={handleSummaryClick}
        >
          {paragraphLabel}
          <span aria-hidden="true" className="toolbar-chevron" />
        </summary>
        <div className="paragraph-panel" role="group" aria-label="正文与标题">
          {formattingActions
            .filter((action) => action.group === "标题")
            .map((action) => formatButton(action))}
        </div>
      </details>
      <details
        className="code-tools"
        data-toolbar-context="code"
        hidden={contextualTool !== "code"}
        onToggle={handleToggle}
        onKeyDown={handleMenuKeyDown}
        onBlur={handleMenuBlur}
      >
        <summary
          aria-label="代码工具"
          data-toolbar-index={
            contextualTool === "code" ? firstPinnedIndex - 1 : undefined
          }
          tabIndex={tabStop === "code" ? 0 : -1}
          onFocus={() => setFocusedControl("code")}
        >
          代码
          <span aria-hidden="true" className="toolbar-chevron" />
        </summary>
        <div className="paragraph-panel" role="group" aria-label="代码工具">
          {codeToolButtons(true)}
          {props.context?.codeIndentation
            ? indentActions
                .filter(
                  (action) =>
                    !quickActions.some(
                      (pinned) => pinned.command === action.command,
                    ),
                )
                .map((action) => formatButton(action))
            : null}
        </div>
      </details>
      <details
        data-toolbar-context="list-tools"
        hidden={contextualTool !== "list-tools"}
        onToggle={handleToggle}
        onKeyDown={handleMenuKeyDown}
        onBlur={handleMenuBlur}
      >
        <summary
          aria-label="列表工具"
          data-toolbar-index={
            contextualTool === "list-tools" ? firstPinnedIndex - 1 : undefined
          }
          tabIndex={tabStop === "list-tools" ? 0 : -1}
          onFocus={() => setFocusedControl("list-tools")}
        >
          列表
          <span aria-hidden="true" className="toolbar-chevron" />
        </summary>
        <div className="paragraph-panel" role="group" aria-label="列表工具">
          {[
            ...(listItems ||
            props.context?.list?.indent ||
            props.context?.list?.outdent
              ? indentActions
              : []),
            ...(hasTaskActions ? taskActions : []),
          ]
            .filter(
              (action) =>
                !visible.some((pinned) => pinned.command === action.command),
            )
            .map((action) => formatButton(action, undefined, false, false))}
          {listItems
            ? (
                [
                  {
                    command: "moveListItemUp",
                    label: "上移列表项",
                    shortcut: "Alt ↑",
                    ariaShortcut: "Alt+ArrowUp",
                    available: listItems.up,
                    reason: "没有可上移的同级列表项",
                  },
                  {
                    command: "moveListItemDown",
                    label: "下移列表项",
                    shortcut: "Alt ↓",
                    ariaShortcut: "Alt+ArrowDown",
                    available: listItems.down,
                    reason: "没有可下移的同级列表项",
                  },
                  {
                    command: "duplicateListItems",
                    label: "复制列表项到下方",
                    available: true,
                  },
                ] as const
              ).map((action) => (
                <button
                  key={action.command}
                  type="button"
                  aria-label={action.label}
                  aria-keyshortcuts={
                    "ariaShortcut" in action ? action.ariaShortcut : undefined
                  }
                  disabled={!action.available}
                  aria-description={
                    !action.available && "reason" in action
                      ? action.reason
                      : undefined
                  }
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={(event) => {
                    const menu =
                      event.currentTarget.closest<HTMLDetailsElement>(
                        "details",
                      );
                    if (menu) menu.open = false;
                    props.onEdit(action.command);
                  }}
                >
                  <span>{action.label}</span>
                  {"shortcut" in action ? <kbd>{action.shortcut}</kbd> : null}
                </button>
              ))
            : null}
        </div>
      </details>
      <details
        className="table-quick-tools"
        data-toolbar-context="table-tools"
        hidden={contextualTool !== "table-tools"}
        onToggle={handleToggle}
        onKeyDown={handleMenuKeyDown}
        onBlur={handleMenuBlur}
      >
        <summary
          aria-label="表格工具"
          data-toolbar-index={
            contextualTool === "table-tools" ? firstPinnedIndex - 1 : undefined
          }
          tabIndex={tabStop === "table-tools" ? 0 : -1}
          onFocus={() => setFocusedControl("table-tools")}
        >
          表格
          <span aria-hidden="true" className="toolbar-chevron" />
        </summary>
        <div
          className="paragraph-panel table-quick-panel"
          role="group"
          aria-label="表格工具"
        >
          {tableResizeButton()}
          <div className="table-quick-insert">
            {quickTableCommands.map((command) => {
              const action = tableActions.find(
                (item) => item.command === command,
              );
              return action ? tableEditButton(action, true) : null;
            })}
          </div>
          {tableEditButton(formatTableSourceAction, true)}
          <div
            className="table-quick-alignment"
            role="group"
            aria-label={
              (props.context?.tableAlignment?.columnCount ?? 0) > 1
                ? "所选列对齐"
                : "当前列对齐"
            }
          >
            {tableActions
              .filter((action) => action.alignment)
              .map((action) => tableEditButton(action, true))}
          </div>
          <button
            type="button"
            onMouseDown={(event) => event.preventDefault()}
            onClick={openFullTableTools}
          >
            更多表格操作
          </button>
        </div>
      </details>
      <details
        className="link-quick-tools"
        data-toolbar-context="link-tools"
        hidden={contextualTool !== "link-tools"}
        onToggle={handleToggle}
        onKeyDown={handleMenuKeyDown}
        onBlur={handleMenuBlur}
      >
        <summary
          aria-label="链接工具"
          data-toolbar-index={
            contextualTool === "link-tools" ? firstPinnedIndex - 1 : undefined
          }
          tabIndex={tabStop === "link-tools" ? 0 : -1}
          onFocus={() => setFocusedControl("link-tools")}
        >
          链接
          <span aria-hidden="true" className="toolbar-chevron" />
        </summary>
        <div className="paragraph-panel" role="group" aria-label="链接工具">
          {props.editableLinkAvailable ? editLinkButton() : null}
          {linkMenuActions.map((action) =>
            formatButton(action, undefined, false, false),
          )}
        </div>
      </details>
      <button
        type="button"
        data-toolbar-context="image-tools"
        hidden={contextualTool !== "image-tools"}
        aria-label="图片属性"
        title={`图片（${writingShortcutLabels.image}）`}
        data-format-command={
          contextualTool === "image-tools" ? "image" : undefined
        }
        data-toolbar-index={
          contextualTool === "image-tools" ? firstPinnedIndex - 1 : undefined
        }
        tabIndex={tabStop === "image-tools" ? 0 : -1}
        onFocus={() => setFocusedControl("image-tools")}
        onMouseDown={(event) => event.preventDefault()}
        onClick={props.onImageProperties}
      >
        图片
      </button>
      <button
        type="button"
        data-toolbar-context="formula-tools"
        hidden={!showFormulaEdit}
        title="编辑 LaTeX 公式"
        aria-label="编辑 LaTeX 公式"
        data-toolbar-index={
          showFormulaEdit
            ? firstPinnedIndex - (contextualTool === "math-tools" ? 2 : 1)
            : undefined
        }
        tabIndex={tabStop === "formula-tools" ? 0 : -1}
        onFocus={() => setFocusedControl("formula-tools")}
        onMouseDown={(event) => event.preventDefault()}
        onClick={props.onEditFormula}
      >
        公式
      </button>
      <button
        type="button"
        data-toolbar-context="math-tools"
        hidden={contextualTool !== "math-tools"}
        title="完成公式编辑（Ctrl/⌘ Enter）"
        aria-label="完成公式编辑"
        data-toolbar-index={
          contextualTool === "math-tools" ? firstPinnedIndex - 1 : undefined
        }
        tabIndex={tabStop === "math-tools" ? 0 : -1}
        onFocus={() => setFocusedControl("math-tools")}
        onMouseDown={(event) => event.preventDefault()}
        onClick={props.onFinishMathBlock}
      >
        完成<span className="finish-formula-suffix">公式</span>
      </button>
      <button
        type="button"
        data-toolbar-context="diagram-tools"
        hidden={contextualTool !== "diagram-tools"}
        aria-label="编辑 Mermaid 图表"
        title="编辑 Mermaid 图表"
        data-toolbar-index={
          contextualTool === "diagram-tools" ? firstPinnedIndex - 1 : undefined
        }
        tabIndex={tabStop === "diagram-tools" ? 0 : -1}
        onFocus={() => setFocusedControl("diagram-tools")}
        onMouseDown={(event) => event.preventDefault()}
        onClick={props.onEditDiagram}
      >
        图表
      </button>
      <button
        type="button"
        data-toolbar-context="alert-tools"
        hidden={contextualTool !== "alert-tools"}
        aria-label="编辑提示块"
        title="编辑提示块"
        data-format-command={
          contextualTool === "alert-tools" ? "alert" : undefined
        }
        data-toolbar-index={
          contextualTool === "alert-tools" ? firstPinnedIndex - 1 : undefined
        }
        tabIndex={tabStop === "alert-tools" ? 0 : -1}
        onFocus={() => setFocusedControl("alert-tools")}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => props.onFormat("alert")}
      >
        提示块
      </button>
      {visible.map((action, index) =>
        formatButton(
          action,
          index + firstPinnedIndex,
          index > 0 && visible[index - 1]?.group !== action.group,
        ),
      )}
      <details
        className="format-menu"
        onToggle={handleToggle}
        onKeyDown={handleMenuKeyDown}
        onBlur={handleMenuBlur}
      >
        <summary
          data-toolbar-index={visibleCount + firstPinnedIndex}
          tabIndex={tabStop === "more" ? 0 : -1}
          onFocus={() => setFocusedControl("more")}
        >
          更多格式
          <span aria-hidden="true" className="toolbar-chevron" />
        </summary>
        <div className="format-panel" role="group" aria-label="更多格式命令">
          {props.context?.diagramImage ? (
            <section className="format-section" aria-label="图表">
              <strong>图表</strong>
              <div>
                {diagramImageActions.map((action) => (
                  <button
                    key={action.id}
                    type="button"
                    disabled={props.copyDisabled}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={(event) => {
                      const menu = event.currentTarget.closest("details");
                      if (menu) menu.open = false;
                      props.onDiagramImage(action.id);
                      props.onReturnToEditor();
                    }}
                  >
                    {action.label}
                  </button>
                ))}
              </div>
            </section>
          ) : null}
          {contextualTool === "diagram-tools" ? (
            <section className="format-section" aria-label="代码工具">
              <strong>代码工具</strong>
              <div>{codeToolButtons(false)}</div>
            </section>
          ) : null}
          {commonOverflow.length ? (
            <section className="format-section" aria-label="常用格式">
              <strong>常用格式</strong>
              <div>{commonOverflow.map((action) => formatButton(action))}</div>
            </section>
          ) : null}
          {!historyVisible ? (
            <section className="format-section" aria-label="编辑历史">
              <strong>编辑历史</strong>
              <div>
                {historyButton("undo")}
                {historyButton("redo")}
              </div>
            </section>
          ) : null}
          <div className="format-section toolbar-customize-entry">
            <div>
              <button
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={(event) => {
                  const menu = event.currentTarget.closest<HTMLDetailsElement>(
                    "details.format-menu",
                  );
                  if (menu) menu.open = false;
                  props.onCustomize();
                }}
              >
                自定义工具栏…
              </button>
              <button
                type="button"
                aria-label={
                  props.position === "top"
                    ? "将工具栏移到底部"
                    : "将工具栏移到顶部"
                }
                onMouseDown={(event) => event.preventDefault()}
                onClick={(event) => {
                  const menu = event.currentTarget.closest<HTMLDetailsElement>(
                    "details.format-menu",
                  );
                  if (menu) {
                    menu.open = false;
                    menu
                      .querySelector<HTMLElement>(":scope > summary")
                      ?.focus({ preventScroll: true });
                  }
                  props.onTogglePosition();
                }}
              >
                {props.position === "top" ? "移到底部" : "移到顶部"}
              </button>
            </div>
          </div>
          {(
            [
              "定位",
              "链接操作",
              "插入",
              "剪贴板",
              "文字",
              "段落与列表",
            ] as const
          ).map((group) => {
            if (group === "剪贴板")
              return (
                <section
                  key={group}
                  className="format-section clipboard-section"
                  aria-label={group}
                >
                  <strong>{group}</strong>
                  <div>
                    {clipboardActions.map((action) => (
                      <button
                        key={action.format}
                        type="button"
                        data-copy-format={action.format}
                        disabled={props.copyDisabled}
                        aria-label={action.label}
                        aria-description={
                          action.format === "markdown"
                            ? `快捷键：${props.copyShortcut}`
                            : action.format === "html"
                              ? "复制 HTML 代码，不含主题样式"
                              : "复制可读文字，表格以制表符分列"
                        }
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={(event) => {
                          const menu =
                            event.currentTarget.closest<HTMLDetailsElement>(
                              "details",
                            );
                          if (menu) menu.open = false;
                          props.onCopyFormat(action.format);
                        }}
                      >
                        <span>{action.label}</span>
                        {action.format === "markdown" ? (
                          <kbd>{props.copyShortcut}</kbd>
                        ) : null}
                      </button>
                    ))}
                    {props.context?.formulaCopy
                      ? formulaCopyActions.map((action) => (
                          <button
                            key={action.id}
                            type="button"
                            disabled={props.copyDisabled}
                            onMouseDown={(event) => event.preventDefault()}
                            onClick={(event) => {
                              const menu =
                                event.currentTarget.closest("details");
                              if (menu) menu.open = false;
                              props.onCopyFormula(action.format);
                              props.onReturnToEditor();
                            }}
                          >
                            {action.label}
                          </button>
                        ))
                      : null}
                    <button
                      type="button"
                      disabled={props.copyDisabled || props.disabled}
                      aria-label={plainTextPasteAction.label}
                      aria-description={`快捷键：${plainTextPasteAction.shortcut}`}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={(event) => {
                        const menu =
                          event.currentTarget.closest<HTMLDetailsElement>(
                            "details",
                          );
                        if (menu) menu.open = false;
                        props.onPastePlainText();
                      }}
                    >
                      <span>{plainTextPasteAction.label}</span>
                      <kbd>{plainTextPasteAction.shortcut}</kbd>
                    </button>
                  </div>
                  <small>未选中文字时复制当前行；表格内复制当前单元格。</small>
                </section>
              );
            const actions = overflow.filter((action) => action.group === group);
            const editLink =
              group === "链接操作" && props.editableLinkAvailable;
            return actions.length || group === "插入" || editLink ? (
              <section
                key={group}
                className="format-section"
                aria-label={group}
              >
                <strong>{group}</strong>
                <div>
                  {actions.map((action) => formatButton(action))}
                  {editLink ? editLinkButton() : null}
                  {group === "插入" ? (
                    <button
                      type="button"
                      disabled={props.disabled || !props.context?.codeLanguage}
                      title={
                        !props.context?.codeLanguage
                          ? "先将光标放入围栏代码块"
                          : undefined
                      }
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={(event) => {
                        const menu =
                          event.currentTarget.closest<HTMLDetailsElement>(
                            "details.format-menu",
                          );
                        if (menu) menu.open = false;
                        props.onCodeLanguage();
                      }}
                    >
                      设置代码块语言…
                    </button>
                  ) : null}
                </div>
              </section>
            ) : null;
          })}
          <section
            className="format-section edit-operations"
            aria-label="编辑操作"
          >
            <strong>编辑操作</strong>
            <div>
              {(
                [
                  {
                    command: "selectLine",
                    label: "选择当前行",
                    shortcut: "Ctrl/⌘ L",
                  },
                  {
                    command: "selectScope",
                    label: "选择样式范围",
                    shortcut: "Ctrl/⌘ E",
                  },
                  {
                    command: "selectSection",
                    label: "选择当前章节",
                    shortcut: undefined,
                  },
                  {
                    command: "deleteWord",
                    label: "删除当前单词",
                    shortcut: props.reservedShortcuts?.includes("Mod-Shift-d")
                      ? undefined
                      : "Ctrl/⌘ Shift D",
                  },
                  {
                    command: "deleteSentenceOrLine",
                    label: "删除当前句或行",
                    shortcut: "Ctrl/⌘ Alt Shift L",
                  },
                  {
                    command: "deleteBlock",
                    label: "删除段落/块",
                    shortcut: undefined,
                  },
                  {
                    command: "deleteStyleScope",
                    label: "删除样式范围",
                    shortcut: undefined,
                  },
                  {
                    command: "duplicateBlock",
                    label: "复制段落或块到下方",
                    shortcut: undefined,
                  },
                  {
                    command: "moveBlockUp",
                    label: "上移段落或块",
                    shortcut: "Alt ↑",
                  },
                  {
                    command: "moveBlockDown",
                    label: "下移段落或块",
                    shortcut: "Alt ↓",
                  },
                  {
                    command: "moveSectionUp",
                    label: "上移当前章节",
                    shortcut: undefined,
                  },
                  {
                    command: "moveSectionDown",
                    label: "下移当前章节",
                    shortcut: undefined,
                  },
                ] as const
              ).map((action) => (
                <button
                  key={action.command}
                  type="button"
                  aria-label={action.label}
                  title={
                    action.command === "deleteStyleScope"
                      ? "删除光标所在的行内样式及其中的文字"
                      : action.command === "deleteSentenceOrLine"
                        ? "删除正文中的当前句、代码或公式中的当前行，或表格中的当前数据行"
                        : action.command === "duplicateBlock"
                          ? "复制当前 Markdown 块或表格数据行"
                          : undefined
                  }
                  disabled={
                    props.navigationDisabled ||
                    props.copyDisabled ||
                    ((action.command.startsWith("delete") ||
                      action.command.startsWith("move") ||
                      action.command === "duplicateBlock") &&
                      props.disabled)
                  }
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={(event) => {
                    const menu =
                      event.currentTarget.closest<HTMLDetailsElement>(
                        "details.format-menu",
                      );
                    if (menu) menu.open = false;
                    props.onEdit(action.command);
                  }}
                >
                  <span>{action.label}</span>
                  {action.shortcut ? <kbd>{action.shortcut}</kbd> : null}
                </button>
              ))}
            </div>
          </section>
          <section className="format-section" aria-label="写作视图">
            <strong>写作视图</strong>
            <details
              className="writing-width-menu"
              onKeyDown={handleMenuKeyDown}
              onBlur={handleMenuBlur}
            >
              <summary>
                写作区宽度 · {resolveWritingWidth(props.writingWidth).label}
              </summary>
              <div role="group" aria-label="写作区宽度">
                {writingWidthPresets.map(({ id, label }) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={props.writingWidth === id}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={(event) => {
                      const control = event.currentTarget;
                      const menu = control.closest<HTMLDetailsElement>(
                        "details.format-menu",
                      );
                      const widths = control.closest<HTMLDetailsElement>(
                        "details.writing-width-menu",
                      );
                      if (widths) widths.open = false;
                      if (menu) menu.open = false;
                      props.onReturnToEditor();
                      props.onWritingWidth(id);
                    }}
                  >
                    <span>{label}</span>
                  </button>
                ))}
              </div>
            </details>
            <details
              className="writing-spacing-menu"
              onKeyDown={handleMenuKeyDown}
              onBlur={handleMenuBlur}
            >
              <summary>行距与段间距</summary>
              {writingSpacingFields.map(({ id: field, label }) => (
                <div key={field} role="group" aria-label={label}>
                  <span>{label}</span>
                  {writingSpacingPresets.map(({ id, label }) => (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={props.writingSpacing[field] === id}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={(event) => {
                        const control = event.currentTarget;
                        const spacing = control.closest<HTMLDetailsElement>(
                          "details.writing-spacing-menu",
                        );
                        const menu = control.closest<HTMLDetailsElement>(
                          "details.format-menu",
                        );
                        if (spacing) spacing.open = false;
                        if (menu) menu.open = false;
                        props.onReturnToEditor();
                        props.onWritingSpacing(field, id);
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              ))}
            </details>
            <details
              className="writing-font-menu"
              onKeyDown={handleMenuKeyDown}
              onBlur={handleMenuBlur}
            >
              <summary>编辑字号 · {props.fontSize} px</summary>
              <div role="group" aria-label="调整编辑字号">
                {writingFontActions.map(({ id, label, key, symbol }) => {
                  const shortcut = writingFontShortcut(key);
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-label={label}
                      title={`${label}（${shortcut}）`}
                      aria-disabled={
                        nextWritingFontSize(props.fontSize, id) ===
                        props.fontSize
                      }
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => props.onAdjustWritingFont(id)}
                    >
                      {id === "reset" ? "恢复默认" : symbol}
                    </button>
                  );
                })}
              </div>
            </details>
            <details
              className="writing-whitespace-menu"
              onKeyDown={handleMenuKeyDown}
              onBlur={handleMenuBlur}
            >
              <summary>空白与换行</summary>
              <div role="group" aria-label="空白与换行选项">
                {writingWhitespaceActions.map(({ mode, label }) => (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={props.whitespace[mode]}
                    data-writing-view={mode}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={(event) => {
                      const menu =
                        event.currentTarget.closest<HTMLDetailsElement>(
                          "details.format-menu",
                        );
                      const options =
                        event.currentTarget.closest<HTMLDetailsElement>(
                          "details.writing-whitespace-menu",
                        );
                      if (options) options.open = false;
                      if (menu) menu.open = false;
                      props.onReturnToEditor();
                      props.onToggleWritingView(mode);
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </details>
            <div>
              {props.onFocusPreview ? (
                <button
                  type="button"
                  aria-keyshortcuts="F6"
                  title="聚焦双栏预览（F6）"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={(event) => {
                    const menu =
                      event.currentTarget.closest<HTMLDetailsElement>(
                        "details.format-menu",
                      );
                    if (menu) menu.open = false;
                    props.onFocusPreview?.();
                  }}
                >
                  <span>聚焦预览</span>
                  <kbd>F6</kbd>
                </button>
              ) : null}
              {[
                { label: "返回链接来源", run: props.onReturnFromLink },
                { label: "前往链接目的地", run: props.onGoForwardToLink },
              ].map(({ label, run }) =>
                run ? (
                  <button
                    key={label}
                    type="button"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={(event) => {
                      const menu =
                        event.currentTarget.closest<HTMLDetailsElement>(
                          "details.format-menu",
                        );
                      if (menu) menu.open = false;
                      run();
                    }}
                  >
                    {label}
                  </button>
                ) : null,
              )}
              {props.fullscreen ? (
                <button
                  type="button"
                  aria-pressed={props.fullscreen.active}
                  disabled={props.fullscreen.changing}
                  title={`${props.fullscreen.active ? "退出全屏" : "进入全屏"}（${props.fullscreen.shortcut}）`}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={(event) => {
                    const menu =
                      event.currentTarget.closest<HTMLDetailsElement>(
                        "details.format-menu",
                      );
                    if (menu) menu.open = false;
                    props.onReturnToEditor();
                    void props.fullscreen?.onToggle();
                  }}
                >
                  <span>全屏</span>
                  <kbd>{props.fullscreen.shortcut}</kbd>
                </button>
              ) : null}
              {headingNavigationActions.map(({ direction, id, label, key }) => (
                <button
                  key={id}
                  type="button"
                  title={`${label}（Alt ${key}）`}
                  aria-label={label}
                  disabled={props.headingNavigationDisabled}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={(event) => {
                    const menu =
                      event.currentTarget.closest<HTMLDetailsElement>(
                        "details.format-menu",
                      );
                    if (menu) menu.open = false;
                    props.onReturnToEditor();
                    props.onNavigateHeading(direction);
                  }}
                >
                  <span>{label}</span>
                  <kbd>Alt {key}</kbd>
                </button>
              ))}
              {writingViewActions.map((action) => (
                <button
                  key={action.mode}
                  type="button"
                  aria-label={action.buttonLabel}
                  aria-pressed={props[action.mode]}
                  title={`${props[action.mode] ? "关闭" : "开启"}${action.label}${action.shortcut ? `（${action.shortcut}）` : ""}`}
                  data-writing-view={action.mode}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={(event) => {
                    const menu =
                      event.currentTarget.closest<HTMLDetailsElement>(
                        "details.format-menu",
                      );
                    if (menu) menu.open = false;
                    props.onToggleWritingView(action.mode);
                    props.onReturnToEditor();
                  }}
                >
                  <span>{action.buttonLabel}</span>
                  {action.shortcut ? <kbd>{action.shortcut}</kbd> : null}
                </button>
              ))}
            </div>
          </section>
          <details
            className="table-tools"
            onKeyDown={handleMenuKeyDown}
            onBlur={handleMenuBlur}
          >
            <summary
              aria-disabled={!tableAvailable}
              tabIndex={tableAvailable ? 0 : -1}
              title={
                props.disabled
                  ? "当前文档只读"
                  : !tableAvailable
                    ? "先将光标放入表格单元格"
                    : undefined
              }
              onClick={handleSummaryClick}
              onMouseDown={handleSummaryClick}
            >
              表格结构操作
            </summary>
            <div role="group" aria-label="表格结构操作">
              {visibleTableActions(props.context?.table).map((action) =>
                tableEditButton(action, false),
              )}
              {tableResizeButton()}
            </div>
          </details>
          <small className="table-tools-hint">
            {props.disabled
              ? "当前文档只读"
              : tableAvailable
                ? "表格内按 Tab / Shift+Tab 切换单元格"
                : "先将光标放入表格单元格，再调整行、列与对齐"}
          </small>
        </div>
      </details>
    </div>
  );
}
