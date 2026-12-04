import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { OpenedWorkspace } from "@mdeditor/document-session";
import { isImeComposing } from "./keyboard-composition.js";
import {
  collectQuickOpenItems,
  searchQuickOpen,
  type QuickOpenItem,
} from "./quick-open-model.js";
import type { WorkspaceTab } from "./workspace.js";

const sourceNames = {
  tab: "已打开",
  recent: "最近文件",
  workspace: "工作区",
} as const;

export function QuickOpen({
  tabs,
  recent,
  workspace,
  onClose,
  onOpen,
}: {
  readonly tabs: readonly WorkspaceTab[];
  readonly recent: readonly string[];
  readonly workspace: OpenedWorkspace | null;
  readonly onClose: () => void;
  readonly onOpen: (item: QuickOpenItem) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const listId = `${id}-files`;
  const [query, setQuery] = useState("");
  const [selectedKey, setSelectedKey] = useState<string>();
  const items = useMemo(
    () => collectQuickOpenItems(tabs, recent, workspace),
    [tabs, recent, workspace],
  );
  const matches = useMemo(() => searchQuickOpen(items, query), [items, query]);
  const activeIndex =
    selectedKey === undefined && matches.length > 0
      ? 0
      : matches.findIndex(({ key }) => key === selectedKey);
  const activeId = activeIndex < 0 ? undefined : `${id}-file-${activeIndex}`;

  useEffect(() => {
    dialog.current?.showModal();
    input.current?.focus();
  }, []);

  useEffect(() => {
    if (activeId)
      document.getElementById(activeId)?.scrollIntoView({ block: "nearest" });
  }, [activeId, query]);

  function dismiss() {
    dialog.current?.close();
    onClose();
  }

  function open(item: QuickOpenItem) {
    dismiss();
    onOpen(item);
  }

  return (
    <dialog
      ref={dialog}
      className="command-palette quick-open"
      aria-labelledby={`${id}-title`}
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
      onClick={(event) => {
        if (event.target === dialog.current) dismiss();
      }}
    >
      <div className="dialog-heading">
        <h2 id={`${id}-title`}>快速打开</h2>
        <button type="button" aria-label="关闭快速打开" onClick={dismiss}>
          关闭
        </button>
      </div>
      <input
        ref={input}
        type="search"
        role="combobox"
        aria-label="搜索文件"
        aria-autocomplete="list"
        aria-expanded={matches.length > 0}
        aria-controls={listId}
        aria-activedescendant={activeId}
        placeholder="按文件名或路径搜索"
        value={query}
        onChange={(event) => {
          setQuery(event.currentTarget.value);
          setSelectedKey(undefined);
        }}
        onKeyDown={(event) => {
          if (
            isImeComposing(event.nativeEvent) ||
            event.ctrlKey ||
            event.metaKey ||
            event.shiftKey ||
            event.altKey
          )
            return;
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            if (matches.length === 0) return;
            event.preventDefault();
            const delta = event.key === "ArrowDown" ? 1 : -1;
            const next =
              activeIndex === -1
                ? delta === 1
                  ? 0
                  : matches.length - 1
                : (activeIndex + delta + matches.length) % matches.length;
            setSelectedKey(matches[next]?.key);
          } else if (event.key === "Enter") {
            event.preventDefault();
            const item = matches[activeIndex];
            if (!event.repeat && item !== undefined) open(item);
          }
        }}
      />
      <ul
        className="command-results"
        role="listbox"
        aria-label="匹配文件"
        id={listId}
        hidden={matches.length === 0}
      >
        {matches.map((item, index) => (
          <li key={item.key} role="presentation">
            <button
              type="button"
              id={`${id}-file-${index}`}
              role="option"
              tabIndex={-1}
              aria-selected={index === activeIndex}
              aria-label={item.name}
              aria-description={`${sourceNames[item.kind]} ${item.detail}`.trim()}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => open(item)}
            >
              <span className="command-result-content">
                <span>{item.name}</span>
                <small>
                  {[sourceNames[item.kind], item.detail]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {matches.length === 0 ? (
        <p role="status">
          {items.length === 0 ? "请先打开文档或工作区。" : "没有匹配的文件。"}
        </p>
      ) : null}
    </dialog>
  );
}
