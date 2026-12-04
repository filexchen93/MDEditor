import { useEffect, useRef, useState } from "react";
import { filterCommands } from "./command-model.js";
import {
  defaultToolbarCommands,
  getFormatShortcut,
  pinnableToolbarActions,
  toolbarActionsFor,
  type WritingToolbarCommand,
} from "./editor-toolbar-model.js";
import { isImeComposing } from "./keyboard-composition.js";

export function ToolbarCustomization({
  value,
  reservedShortcuts,
  onApply,
  onClose,
}: {
  readonly value: readonly WritingToolbarCommand[];
  readonly reservedShortcuts: readonly string[];
  readonly onApply: (commands: readonly WritingToolbarCommand[]) => void;
  readonly onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const order = useRef<HTMLSelectElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const choices = useRef<HTMLSelectElement>(null);
  const focusAfterDraft = useRef<"order" | "search">("order");
  const [draft, setDraft] = useState(value);
  const [selected, setSelected] = useState<string>(value[0] ?? "");
  const [candidate, setCandidate] = useState("");
  const [query, setQuery] = useState("");
  const searching = query.trim().length > 0;
  const index = draft.findIndex((command) => command === selected);
  const available = pinnableToolbarActions
    .filter((action) => !draft.includes(action.command))
    .map((action) => ({
      ...action,
      keywords: [
        action.command,
        action.group,
        action.title,
        action.keywords,
      ].join(" "),
      shortcut: getFormatShortcut(action, reservedShortcuts),
    }));
  const results = filterCommands(available, query);
  const groups = new Map<string, (typeof available)[number][]>();
  for (const action of results) {
    const group = groups.get(action.group);
    if (group) group.push(action);
    else groups.set(action.group, [action]);
  }
  const nextAction =
    results.find((action) => action.command === candidate) ?? results[0];
  const emptyMessage = available.length
    ? "没有匹配的命令"
    : "所有可选格式均已固定";
  const updateSearch = (value: string) => {
    setCandidate("");
    setQuery(value);
  };

  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  useEffect(() => {
    if (focusAfterDraft.current === "search") {
      search.current?.focus();
      search.current?.select();
    } else order.current?.focus();
  }, [draft]);

  const dismiss = () => {
    dialog.current?.close();
    onClose();
  };
  const updateDraft = (
    commands: readonly WritingToolbarCommand[],
    selection: string,
    focus: "order" | "search" = "order",
  ) => {
    focusAfterDraft.current = focus;
    setDraft(commands);
    setSelected(selection);
  };
  const move = (target: number) => {
    const command = draft[index];
    if (!command || target < 0 || target >= draft.length || target === index)
      return;
    const commands = [...draft];
    commands.splice(index, 1);
    commands.splice(target, 0, command);
    updateDraft(commands, command);
  };
  const remove = () => {
    const commands = draft.filter((command) => command !== selected);
    updateDraft(commands, commands[Math.min(index, commands.length - 1)] ?? "");
  };
  const pin = () => {
    if (!nextAction) return;
    updateDraft(
      [nextAction.command, ...draft],
      nextAction.command,
      searching ? "search" : "order",
    );
  };

  return (
    <dialog
      ref={dialog}
      className="toolbar-customization"
      aria-labelledby="toolbar-customization-title"
      onKeyDown={(event) => {
        if (isImeComposing(event.nativeEvent)) return;
        if (
          (event.ctrlKey || event.metaKey) &&
          !event.shiftKey &&
          !event.altKey &&
          event.key.toLowerCase() === "f"
        ) {
          event.preventDefault();
          event.stopPropagation();
          search.current?.focus();
          search.current?.select();
        }
      }}
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onApply(draft);
          dismiss();
        }}
      >
        <div className="dialog-heading">
          <h2 id="toolbar-customization-title">自定义工具栏</h2>
        </div>
        <div className="toolbar-customization-fields">
          <label>
            已固定的格式
            <select
              ref={order}
              size={6}
              value={selected}
              aria-describedby="toolbar-customization-hint"
              onChange={(event) => setSelected(event.currentTarget.value)}
            >
              {draft.length === 0 ? (
                <option value="">未固定任何格式</option>
              ) : null}
              {toolbarActionsFor(draft).map((action) => (
                <option key={action.command} value={action.command}>
                  {action.label}
                </option>
              ))}
            </select>
          </label>
          <small id="toolbar-customization-hint">
            按列表顺序显示。放不下的格式位于“更多格式 → 常用格式”。
          </small>
          <div
            className="toolbar-customization-actions"
            role="group"
            aria-label="调整已固定格式"
          >
            <button type="button" disabled={index <= 0} onClick={() => move(0)}>
              置顶
            </button>
            <button
              type="button"
              disabled={index <= 0}
              onClick={() => move(index - 1)}
            >
              前移
            </button>
            <button
              type="button"
              disabled={index < 0 || index === draft.length - 1}
              onClick={() => move(index + 1)}
            >
              后移
            </button>
            <button type="button" disabled={index < 0} onClick={remove}>
              取消固定
            </button>
          </div>
          <label>
            搜索可固定的命令
            <input
              ref={search}
              type="search"
              value={query}
              aria-keyshortcuts="Control+f Meta+f"
              onChange={(event) => updateSearch(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (isImeComposing(event.nativeEvent)) return;
                if (event.key === "Enter") {
                  event.preventDefault();
                  if (searching) pin();
                } else if (event.key === "Escape" && searching) {
                  event.preventDefault();
                  event.stopPropagation();
                  updateSearch("");
                } else if (event.key === "ArrowDown" && nextAction) {
                  event.preventDefault();
                  choices.current?.focus();
                }
              }}
            />
          </label>
          {searching ? (
            <small role="status">
              {results.length ? `${results.length} 个匹配命令` : emptyMessage}
            </small>
          ) : null}
          <div className="toolbar-customization-add">
            <label>
              可固定的格式
              <select
                ref={choices}
                value={nextAction?.command ?? ""}
                onChange={(event) => setCandidate(event.currentTarget.value)}
                disabled={!nextAction}
              >
                {!nextAction ? (
                  <option value="">
                    {searching ? "无可选项" : emptyMessage}
                  </option>
                ) : null}
                {[...groups].map(([group, actions]) => (
                  <optgroup key={group} label={group}>
                    {actions.map((action) => (
                      <option key={action.command} value={action.command}>
                        {action.label}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </label>
            <button type="button" disabled={!nextAction} onClick={pin}>
              固定到首位
            </button>
          </div>
        </div>
        <div className="toolbar-customization-actions toolbar-customization-footer">
          <button
            type="button"
            onClick={() =>
              updateDraft(
                defaultToolbarCommands,
                defaultToolbarCommands[0] ?? "",
              )
            }
          >
            恢复默认
          </button>
          <button type="button" onClick={dismiss}>
            取消
          </button>
          <button type="submit">应用</button>
        </div>
      </form>
    </dialog>
  );
}
