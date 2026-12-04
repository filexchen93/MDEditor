import { useEffect, useId, useRef, useState } from "react";
import {
  filterCommands,
  preferredCommand,
  type AppCommand,
} from "./command-model.js";
import { isImeComposing } from "./keyboard-composition.js";

export function CommandPalette({
  commands,
  documentId,
  onClose,
}: {
  readonly commands: readonly AppCommand[];
  readonly documentId: string;
  readonly onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const listId = `${id}-commands`;
  const [query, setQuery] = useState("");
  const [selection, setSelection] = useState(() => ({
    documentId,
    commandId: commands.find((command) => !command.disabled)?.id ?? null,
  }));
  const results = filterCommands(commands, query);
  const available = results.filter((command) => !command.disabled);
  const unavailableMatch =
    !selection.commandId && preferredCommand(results, query)?.disabled;
  const active =
    selection.documentId === documentId
      ? available.find((command) => command.id === selection.commandId)
      : undefined;
  // A restored command must be selected again after it disappears or its document changes.
  if (
    selection.documentId !== documentId ||
    (selection.commandId !== null && !active)
  ) {
    setSelection({ documentId, commandId: null });
  }
  const select = (commandId: string | null) =>
    setSelection({ documentId, commandId });
  const activeIndex = results.findIndex((command) => command.id === active?.id);
  const activeOptionId =
    activeIndex < 0 ? undefined : `${id}-option-${activeIndex}`;
  useEffect(() => {
    dialog.current?.showModal();
    input.current?.focus();
  }, []);
  useEffect(() => {
    if (activeOptionId)
      document
        .getElementById(activeOptionId)
        ?.scrollIntoView({ block: "nearest" });
  }, [activeOptionId, query]);

  const execute = (command: AppCommand) => {
    if (command.disabled) return;
    dialog.current?.close();
    onClose();
    command.run();
  };
  const dismiss = () => {
    dialog.current?.close();
    onClose();
  };
  return (
    <dialog
      ref={dialog}
      className="command-palette"
      aria-labelledby="command-palette-title"
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
      onClick={(event) => {
        if (event.target === dialog.current) dismiss();
      }}
    >
      <div className="command-palette-content">
        <div className="dialog-heading">
          <h2 id="command-palette-title">命令面板</h2>
          <button type="button" aria-label="关闭命令面板" onClick={dismiss}>
            关闭
          </button>
        </div>
        <input
          ref={input}
          type="search"
          role="combobox"
          aria-label="搜索命令"
          aria-autocomplete="list"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={activeOptionId}
          placeholder="搜索命令，例如：保存、粗体、导出…"
          value={query}
          onChange={(event) => {
            const nextQuery = event.currentTarget.value;
            setQuery(nextQuery);
            const next = preferredCommand(
              filterCommands(commands, nextQuery),
              nextQuery,
            );
            select(next && !next.disabled ? next.id : null);
          }}
          onKeyDown={(event) => {
            if (isImeComposing(event.nativeEvent)) return;
            if (event.key === "Escape") {
              event.preventDefault();
              dismiss();
              return;
            }
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              if (
                available.length === 0 ||
                event.ctrlKey ||
                event.metaKey ||
                event.altKey ||
                event.shiftKey
              )
                return;
              event.preventDefault();
              const index = available.findIndex(
                (command) => command.id === active?.id,
              );
              const next =
                index < 0
                  ? event.key === "ArrowDown"
                    ? 0
                    : available.length - 1
                  : (index +
                      (event.key === "ArrowDown" ? 1 : -1) +
                      available.length) %
                    available.length;
              select(available[next]?.id ?? null);
            }
            if (
              event.key === "Enter" &&
              active &&
              !event.ctrlKey &&
              !event.metaKey &&
              !event.altKey &&
              !event.shiftKey
            ) {
              event.preventDefault();
              execute(active);
            }
          }}
        />
        <ul
          id={listId}
          role="listbox"
          className="command-results"
          aria-label="匹配命令"
        >
          {results.map((command, index) => {
            const reason = command.disabled
              ? (command.disabledReason ?? "当前命令不可用")
              : undefined;
            return (
              <li key={command.id} role="presentation">
                <button
                  id={`${id}-option-${index}`}
                  type="button"
                  role="option"
                  aria-selected={command.id === active?.id}
                  aria-disabled={command.disabled || undefined}
                  tabIndex={-1}
                  aria-label={command.label}
                  aria-description={
                    [
                      command.shortcut
                        ? `快捷键：${command.shortcut}`
                        : undefined,
                      reason,
                    ]
                      .filter(Boolean)
                      .join("；") || undefined
                  }
                  disabled={command.disabled}
                  onMouseDown={(event) => event.preventDefault()}
                  onFocus={() => select(command.id)}
                  onClick={() => execute(command)}
                >
                  <span className="command-result-content">
                    <span>{command.label}</span>
                    {reason ? <small>{reason}</small> : null}
                  </span>
                  {command.shortcut ? <kbd>{command.shortcut}</kbd> : null}
                </button>
              </li>
            );
          })}
        </ul>
        {results.length === 0 ? (
          <p role="status">没有匹配的命令</p>
        ) : available.length === 0 ? (
          <p role="status" className="command-results-status">
            {results.length === 1
              ? (results[0]?.disabledReason ?? "当前命令不可用")
              : "匹配的命令当前均不可用，请查看各项说明"}
          </p>
        ) : unavailableMatch ? (
          <p role="status">匹配的命令当前不可用，可用 ↑ ↓ 选择其他命令</p>
        ) : !active ? (
          <p role="status">命令状态已变化，请用 ↑ ↓ 或修改搜索词重新选择</p>
        ) : null}
        <small>↑ ↓ 选择 · Enter 执行 · Esc 关闭</small>
      </div>
    </dialog>
  );
}
