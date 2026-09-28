import { useEffect, useRef, useState } from "react";
import { filterCommands, type AppCommand } from "./command-model.js";

export function CommandPalette({
  commands,
  onClose,
}: {
  readonly commands: readonly AppCommand[];
  readonly onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const results = filterCommands(commands, query);
  useEffect(() => {
    dialog.current?.showModal();
    input.current?.focus();
  }, []);

  const execute = (command: AppCommand) => {
    if (command.disabled) return;
    dialog.current?.close();
    onClose();
    window.requestAnimationFrame(command.run);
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
          aria-label="搜索命令"
          placeholder="搜索命令，例如：保存、粗体、导出…"
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              dialog.current
                ?.querySelector<HTMLButtonElement>(
                  ".command-results button:not(:disabled)",
                )
                ?.focus();
            }
            if (event.key === "Enter") {
              const command = results.find((result) => !result.disabled);
              if (command !== undefined) {
                event.preventDefault();
                execute(command);
              }
            }
          }}
        />
        <ul
          className="command-results"
          aria-label="匹配命令"
          onKeyDown={(event) => {
            if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
            event.preventDefault();
            const buttons = [
              ...event.currentTarget.querySelectorAll<HTMLButtonElement>(
                "button:not(:disabled)",
              ),
            ];
            const index = buttons.indexOf(
              document.activeElement as HTMLButtonElement,
            );
            const next = index + (event.key === "ArrowDown" ? 1 : -1);
            if (next < 0) input.current?.focus();
            else buttons[next % buttons.length]?.focus();
          }}
        >
          {results.map((command) => (
            <li key={command.id}>
              <button
                type="button"
                disabled={command.disabled}
                onClick={() => execute(command)}
              >
                <span>{command.label}</span>
                {command.shortcut ? <kbd>{command.shortcut}</kbd> : null}
              </button>
            </li>
          ))}
        </ul>
        {results.length === 0 ? <p role="status">没有匹配的命令</p> : null}
        <small>↑ ↓ 选择 · Enter 执行 · Esc 关闭</small>
      </div>
    </dialog>
  );
}
