import { useLayoutEffect, useRef } from "react";

export type DocumentTabAction =
  "rename" | "copyPath" | "reveal" | "revealInWorkspace";

export function DocumentTabMenu({
  x,
  y,
  canRename,
  canAccessPath,
  canRevealInWorkspace,
  onAction,
  onClose,
}: {
  readonly x: number;
  readonly y: number;
  readonly canRename: boolean;
  readonly canAccessPath: boolean;
  readonly canRevealInWorkspace: boolean;
  readonly onAction: (action: DocumentTabAction) => void;
  readonly onClose: (restoreFocus?: boolean) => void;
}) {
  const menu = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = menu.current;
    if (element === null) return;
    const bounds = element.getBoundingClientRect();
    element.style.left = `${Math.max(8, Math.min(x, window.innerWidth - bounds.width - 8))}px`;
    element.style.top = `${Math.max(8, Math.min(y, window.innerHeight - bounds.height - 8))}px`;
    (
      element.querySelector<HTMLButtonElement>("button:not(:disabled)") ??
      element
    ).focus();
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !element.contains(event.target))
        onClose(false);
    };
    document.addEventListener("pointerdown", outside, true);
    const resized = () => onClose(false);
    window.addEventListener("resize", resized);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("resize", resized);
    };
  }, [x, y, onClose]);
  return (
    <div
      ref={menu}
      className="document-tab-menu"
      role="menu"
      aria-label="文档操作"
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key === "Escape" || event.key === "Tab") {
          event.preventDefault();
          event.stopPropagation();
          onClose();
          return;
        }
        const buttons = [
          ...event.currentTarget.querySelectorAll<HTMLButtonElement>(
            "button:not(:disabled)",
          ),
        ];
        const current = buttons.findIndex(
          (button) => button === document.activeElement,
        );
        const next =
          event.key === "ArrowDown"
            ? (current + 1) % buttons.length
            : event.key === "ArrowUp"
              ? (current - 1 + buttons.length) % buttons.length
              : event.key === "Home"
                ? 0
                : event.key === "End"
                  ? buttons.length - 1
                  : -1;
        if (next >= 0) {
          event.preventDefault();
          buttons[next]?.focus();
        }
      }}
    >
      <button
        role="menuitem"
        type="button"
        disabled={!canRename}
        onClick={() => onAction("rename")}
      >
        重命名… <kbd>F2</kbd>
      </button>
      <button
        role="menuitem"
        type="button"
        disabled={!canAccessPath}
        onClick={() => onAction("copyPath")}
      >
        复制文件路径
      </button>
      {canRevealInWorkspace ? (
        <button
          role="menuitem"
          type="button"
          onClick={() => onAction("revealInWorkspace")}
        >
          在工作区定位文件
        </button>
      ) : null}
      <button
        role="menuitem"
        type="button"
        disabled={!canAccessPath}
        onClick={() => onAction("reveal")}
      >
        在文件夹中显示
      </button>
    </div>
  );
}
