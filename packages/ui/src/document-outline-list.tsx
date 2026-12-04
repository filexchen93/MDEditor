import { memo, useState, type KeyboardEvent } from "react";
import type {
  OutlineItem,
  OutlineSectionMoves,
  OutlineViewItem,
} from "@mdeditor/editor-core";
import { isImeComposing } from "./keyboard-composition.js";
import { focusOutlineHeading } from "./outline-navigation.js";

export const DocumentOutlineList = memo(function DocumentOutlineList({
  items,
  outlineSnapshot,
  collapsed,
  filtering,
  flat,
  updating,
  sectionMoves,
  actionsDisabled,
  moveDisabled,
  onToggle,
  onJump,
  onMove,
  onPlace,
  onSelect,
  onCopyLink,
  onReturnToEditor,
}: {
  readonly items: readonly OutlineViewItem[];
  readonly outlineSnapshot: readonly OutlineItem[];
  readonly collapsed: ReadonlySet<number>;
  readonly filtering: boolean;
  readonly flat: boolean;
  readonly updating: boolean;
  readonly sectionMoves: ReadonlyMap<number, OutlineSectionMoves>;
  readonly actionsDisabled: boolean;
  readonly moveDisabled: boolean;
  readonly onToggle: (from: number) => void;
  readonly onJump: (from: number) => void;
  readonly onMove: (from: number, direction: -1 | 1) => void;
  readonly onPlace: (from: number, trigger: HTMLButtonElement | null) => void;
  readonly onSelect: (from: number) => void;
  readonly onCopyLink: (from: number) => void;
  readonly onReturnToEditor: () => void;
}) {
  const [openActions, setOpenActions] = useState<{
    from: number;
    snapshot: readonly OutlineItem[];
  } | null>(null);

  function handleKeyDown(event: KeyboardEvent<HTMLOListElement>) {
    if (
      event.defaultPrevented ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      isImeComposing(event.nativeEvent)
    )
      return;
    const button = event.target;
    if (
      !(button instanceof HTMLButtonElement) ||
      !button.closest(".outline-row")
    )
      return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onReturnToEditor();
      return;
    }
    if (updating || !button.matches(".outline-jump")) return;
    const index = Number(button.closest("li")?.dataset.outlineIndex);
    const item = items[index];
    if (!item) return;
    const hierarchical = !flat && !filtering;
    let target = index;
    switch (event.key) {
      case "ArrowUp":
        target--;
        break;
      case "ArrowDown":
        target++;
        break;
      case "Home":
        target = 0;
        break;
      case "End":
        target = items.length - 1;
        break;
      case "ArrowLeft":
        if (!hierarchical) return;
        if (item.hasChildren && !collapsed.has(item.from)) onToggle(item.from);
        else {
          let parent = index - 1;
          while (parent >= 0 && items[parent]!.level >= item.level) parent--;
          if (parent >= 0) target = parent;
        }
        break;
      case "ArrowRight":
        if (!hierarchical) return;
        if (item.hasChildren && collapsed.has(item.from)) onToggle(item.from);
        else if (item.hasChildren) target++;
        break;
      default:
        return;
    }
    event.preventDefault();
    const next = items[target];
    if (target === index || !next) return;
    const heading = event.currentTarget.ownerDocument.getElementById(
      `outline-heading-${next.from}`,
    );
    if (heading instanceof HTMLButtonElement && !heading.disabled)
      focusOutlineHeading(heading);
  }

  return (
    <ol className="outline-list" onKeyDown={handleKeyDown}>
      {items.map((item, index) => {
        const isCollapsed = collapsed.has(item.from);
        const moves = sectionMoves.get(item.from);
        const expanded =
          !actionsDisabled &&
          openActions?.snapshot === outlineSnapshot &&
          openActions.from === item.from;
        const actionLabel = `${item.documentHeading ? "章节操作" : "标题操作"}：${item.text}`;
        return (
          <li
            key={item.from}
            data-outline-index={index}
            onKeyDown={(event) => {
              if (
                !expanded ||
                event.key !== "Escape" ||
                isImeComposing(event.nativeEvent)
              )
                return;
              event.preventDefault();
              event.stopPropagation();
              setOpenActions(null);
              event.currentTarget
                .querySelector<HTMLButtonElement>(".outline-section-toggle")
                ?.focus();
            }}
          >
            <div
              className="outline-row"
              style={{ paddingLeft: flat ? 6 : 6 + (item.level - 1) * 14 }}
            >
              {flat ? null : item.hasChildren && !filtering ? (
                <button
                  className="outline-toggle"
                  type="button"
                  disabled={updating}
                  aria-label={`${isCollapsed ? "展开" : "折叠"}：${item.text}`}
                  aria-expanded={!isCollapsed}
                  onClick={() => onToggle(item.from)}
                >
                  <span aria-hidden="true">{isCollapsed ? "▸" : "▾"}</span>
                </button>
              ) : (
                <span className="outline-toggle-placeholder" />
              )}
              <button
                id={`outline-heading-${item.from}`}
                className="outline-jump"
                type="button"
                disabled={updating}
                title={`跳转到：${item.text}`}
                onClick={() => onJump(item.from)}
              >
                <span aria-hidden="true">H{item.level}</span>
                {item.text}
              </button>
              <button
                className="outline-section-toggle"
                type="button"
                disabled={actionsDisabled}
                aria-label={actionLabel}
                aria-expanded={expanded}
                title={item.documentHeading ? "章节操作" : "标题操作"}
                onClick={() =>
                  setOpenActions(
                    expanded
                      ? null
                      : { from: item.from, snapshot: outlineSnapshot },
                  )
                }
              >
                <span aria-hidden="true">…</span>
              </button>
            </div>
            {expanded ? (
              <div
                className="outline-section-actions"
                role="group"
                aria-label={actionLabel}
              >
                {moves ? (
                  <>
                    <button
                      type="button"
                      disabled={moveDisabled || !moves.up}
                      onClick={() => {
                        setOpenActions(null);
                        onMove(item.from, -1);
                      }}
                    >
                      上移章节
                    </button>
                    <button
                      type="button"
                      disabled={moveDisabled || !moves.down}
                      onClick={() => {
                        setOpenActions(null);
                        onMove(item.from, 1);
                      }}
                    >
                      下移章节
                    </button>
                    <button
                      type="button"
                      disabled={moveDisabled}
                      onClick={(event) => {
                        const trigger = event.currentTarget
                          .closest("li")
                          ?.querySelector<HTMLButtonElement>(
                            ".outline-section-toggle",
                          );
                        setOpenActions(null);
                        onPlace(item.from, trigger ?? null);
                      }}
                    >
                      移动章节到…
                    </button>
                  </>
                ) : null}
                {item.documentHeading ? (
                  <button
                    type="button"
                    onClick={() => {
                      setOpenActions(null);
                      onSelect(item.from);
                    }}
                  >
                    选中整章
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={(event) => {
                    setOpenActions(null);
                    event.currentTarget
                      .closest("li")
                      ?.querySelector<HTMLButtonElement>(
                        ".outline-section-toggle",
                      )
                      ?.focus();
                    onCopyLink(item.from);
                  }}
                >
                  复制标题链接
                </button>
              </div>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
});
