import type { KeyboardEvent, SyntheticEvent } from "react";
import type { AppCommand } from "./command-model.js";

const sections = [
  [
    "历史与剪贴板",
    [
      "undo",
      "redo",
      "cut",
      "copy",
      "paste",
      "copy-markdown",
      "copy-html",
      "copy-plain",
      "copy-code-block",
      "paste-plain-text",
    ],
  ],
  [
    "查找与定位",
    [
      "search",
      "replace",
      "find-next",
      "find-previous",
      "find-select-matches",
      "reveal-selection",
      "jump-to-line",
      "jump-document-start",
      "jump-document-end",
    ],
  ],
  [
    "选区",
    [
      "select-document-all",
      "select-word-or-match",
      "select-current-line",
      "select-style-scope",
      "select-section",
      "select-code-body",
    ],
  ],
  [
    "段落与章节",
    [
      "auto-indent-code-block",
      "duplicate-current-block",
      "move-block-up",
      "move-block-down",
      "move-section-up",
      "move-section-down",
      "delete-current-word",
      "delete-sentence-or-line",
      "delete-current-block",
      "delete-style-scope",
    ],
  ],
] as const;

interface Props {
  readonly commands: readonly AppCommand[];
  readonly standby: boolean;
  readonly onToggle: (event: SyntheticEvent<HTMLDetailsElement>) => void;
  readonly onKeyDown: (event: KeyboardEvent<HTMLDetailsElement>) => void;
}

export function EditMenu({ commands, standby, onToggle, onKeyDown }: Props) {
  const actions = new Map(commands.map((command) => [command.id, command]));
  return (
    <details
      className="edit-menu"
      onKeyDown={onKeyDown}
      onToggle={onToggle}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget))
          event.currentTarget.open = false;
      }}
    >
      <summary>编辑</summary>
      <div
        className="settings-panel edit-panel"
        role="group"
        aria-label="编辑菜单"
      >
        {sections.map(([heading, ids]) => (
          <section key={heading} aria-label={heading}>
            <strong>{heading}</strong>
            {ids.map((id) => {
              const action = actions.get(id);
              if (!action) return null;
              const unavailable = standby
                ? "请先打开或新建文档"
                : action.disabledReason;
              const label =
                id === "search"
                  ? "查找文本"
                  : action.label.replace(/^编辑：/u, "");
              return (
                <button
                  key={id}
                  type="button"
                  disabled={standby || action.disabled}
                  title={unavailable}
                  aria-description={
                    unavailable ??
                    (action.shortcut ? `快捷键：${action.shortcut}` : undefined)
                  }
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={(event) => {
                    const menu = event.currentTarget.closest("details");
                    if (menu) {
                      menu
                        .querySelector("summary")
                        ?.focus({ preventScroll: true });
                      menu.open = false;
                    }
                    action.run();
                  }}
                >
                  <span>{label}</span>
                  {action.shortcut ? (
                    <kbd aria-hidden="true">{action.shortcut}</kbd>
                  ) : null}
                </button>
              );
            })}
          </section>
        ))}
      </div>
    </details>
  );
}
