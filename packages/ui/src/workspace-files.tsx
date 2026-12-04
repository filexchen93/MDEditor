import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type UIEvent,
  type KeyboardEvent,
  type PointerEvent,
  type Ref,
} from "react";

import type {
  OpenedWorkspace,
  WorkspaceEntry,
  WorkspaceImageInspection,
  WorkspaceImageIssue,
  WorkspaceSearchMatch,
  WorkspaceSearchOptions,
} from "@mdeditor/document-session";
import {
  WorkspaceDiscovery,
  type WorkspaceSearchPhase,
} from "./workspace-discovery.js";
import {
  deriveVirtualRange,
  deriveWorkspaceTree,
  WORKSPACE_ROW_HEIGHT,
  type WorkspaceFileOrder,
  type WorkspaceFileKind,
} from "./workspace-files-model.js";
import { isImeComposing } from "./keyboard-composition.js";

export interface WorkspaceFilesHandle {
  revealEntry: (entry: WorkspaceEntry) => void;
}

const DEFAULT_VIEWPORT_HEIGHT = 480;
const MARKDOWN_EXTENSIONS = [".md", ".markdown", ".mdown", ".mkd"];
const IMAGE_EXTENSIONS = [".avif", ".gif", ".jpeg", ".jpg", ".png", ".webp"];

function isMarkdownEntry(entry: WorkspaceEntry): boolean {
  const lower = entry.name.toLocaleLowerCase();
  return MARKDOWN_EXTENSIONS.some((extension) => lower.endsWith(extension));
}

function isImageEntry(entry: WorkspaceEntry): boolean {
  if (entry.kind !== "file") return false;
  const lower = entry.name.toLocaleLowerCase();
  return IMAGE_EXTENSIONS.some((extension) => lower.endsWith(extension));
}

export interface WorkspaceFilesProps {
  readonly workspace: OpenedWorkspace;
  readonly hidden: boolean;
  readonly activeEntry?: WorkspaceEntry;
  readonly revealRef: Ref<WorkspaceFilesHandle>;
  readonly busy: boolean;
  readonly onOpen: (entry: WorkspaceEntry) => void;
  readonly canInsertLink: boolean;
  readonly onInsertLink: (entry: WorkspaceEntry, position?: number) => boolean;
  readonly linkDropPoint: (
    x: number,
    y: number,
  ) => {
    readonly position: number;
    readonly left: number;
    readonly top: number;
    readonly height: number;
  } | null;
  readonly onRefresh: () => void;
  readonly onSwitchFolder: () => void;
  readonly onClose: () => void;
  readonly onCreateFile: (relativePath: string) => Promise<boolean>;
  readonly onCreateDirectory: (relativePath: string) => Promise<boolean>;
  readonly onImportImage: () => Promise<boolean>;
  readonly onInspectImages: () => Promise<WorkspaceImageInspection | null>;
  readonly onConsolidateImages: (
    destinationRelativePath: string,
  ) => Promise<boolean>;
  readonly onOpenImageIssue: (issue: WorkspaceImageIssue) => void;
  readonly onMove: (
    entry: WorkspaceEntry,
    destinationRelativePath: string,
  ) => Promise<boolean>;
  readonly onCopy: (
    entry: WorkspaceEntry,
    destinationRelativePath: string,
  ) => Promise<boolean>;
  readonly onCopyImageWithReferences: (
    entry: WorkspaceEntry,
    destinationRelativePath: string,
  ) => Promise<boolean>;
  readonly onDelete: (entry: WorkspaceEntry) => Promise<boolean>;
  readonly searchAvailable: boolean;
  readonly searchFocusRequest: number;
  readonly searchPhase: WorkspaceSearchPhase;
  readonly searchMatches: readonly WorkspaceSearchMatch[];
  readonly searchTruncated: boolean;
  readonly onOpenSearchMatch: (match: WorkspaceSearchMatch) => void;
  readonly onStartSearch: (
    query: string,
    options: WorkspaceSearchOptions,
  ) => void;
  readonly onCancelSearch: () => void;
  readonly onExitSearch: () => void;
  readonly onDismissOverlay?: () => void;
}

export function WorkspaceFiles({
  workspace,
  hidden,
  activeEntry,
  revealRef,
  busy,
  onOpen,
  canInsertLink,
  onInsertLink,
  linkDropPoint,
  onRefresh,
  onSwitchFolder,
  onClose,
  onCreateFile,
  onCreateDirectory,
  onImportImage,
  onInspectImages,
  onConsolidateImages,
  onOpenImageIssue,
  onMove,
  onCopy,
  onCopyImageWithReferences,
  onDelete,
  searchAvailable,
  searchFocusRequest,
  searchPhase,
  searchMatches,
  searchTruncated,
  onOpenSearchMatch,
  onStartSearch,
  onCancelSearch,
  onExitSearch,
  onDismissOverlay,
}: WorkspaceFilesProps) {
  const [filter, setFilter] = useState("");
  const linkDrag = useRef<{
    readonly entry: WorkspaceEntry;
    readonly sourcePath: string;
    readonly button: HTMLButtonElement;
    readonly pointerId: number;
    readonly x: number;
    readonly y: number;
    moved: boolean;
  } | null>(null);
  const suppressFileClick = useRef<string | null>(null);
  const [dragPreview, setDragPreview] = useState<{
    readonly name: string;
    readonly x: number;
    readonly y: number;
    readonly drop: ReturnType<WorkspaceFilesProps["linkDropPoint"]>;
  } | null>(null);
  const cancelLinkDrag = useCallback(() => {
    const drag = linkDrag.current;
    if (!drag) return;
    linkDrag.current = null;
    if (drag.moved) {
      suppressFileClick.current = drag.entry.relativePath;
      setDragPreview(null);
    }
    if (drag.button.hasPointerCapture(drag.pointerId))
      drag.button.releasePointerCapture(drag.pointerId);
  }, []);
  useEffect(() => {
    const cancelOnEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape" || !linkDrag.current?.moved) return;
      event.preventDefault();
      event.stopPropagation();
      cancelLinkDrag();
    };
    const cancelReleasedPointer = (event: globalThis.PointerEvent) => {
      if (linkDrag.current?.pointerId === event.pointerId) cancelLinkDrag();
    };
    window.addEventListener("keydown", cancelOnEscape, true);
    window.addEventListener("blur", cancelLinkDrag);
    window.addEventListener("pointerup", cancelReleasedPointer);
    window.addEventListener("pointercancel", cancelReleasedPointer);
    return () => {
      window.removeEventListener("keydown", cancelOnEscape, true);
      window.removeEventListener("blur", cancelLinkDrag);
      window.removeEventListener("pointerup", cancelReleasedPointer);
      window.removeEventListener("pointercancel", cancelReleasedPointer);
    };
  }, [cancelLinkDrag]);
  function startLinkDrag(
    event: PointerEvent<HTMLButtonElement>,
    entry: WorkspaceEntry,
  ) {
    if (linkDrag.current) return;
    suppressFileClick.current = null;
    if (
      event.button !== 0 ||
      !event.isPrimary ||
      event.pointerType === "touch" ||
      !canInsertLink ||
      !activeEntry ||
      entry.relativePath === activeEntry.relativePath
    )
      return;
    event.currentTarget.setPointerCapture(event.pointerId);
    linkDrag.current = {
      entry,
      sourcePath: activeEntry.relativePath,
      button: event.currentTarget,
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      moved: false,
    };
  }
  function moveLinkDrag(event: PointerEvent<HTMLButtonElement>) {
    const drag = linkDrag.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (!canInsertLink || activeEntry?.relativePath !== drag.sourcePath) {
      cancelLinkDrag();
      return;
    }
    if (
      !drag.moved &&
      Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 6
    )
      return;
    drag.moved = true;
    event.preventDefault();
    setDragPreview({
      name: drag.entry.name,
      x: Math.max(8, Math.min(event.clientX + 12, window.innerWidth - 236)),
      y: Math.min(event.clientY + 14, window.innerHeight - 36),
      drop: linkDropPoint(event.clientX, event.clientY),
    });
  }
  function dropWorkspaceLink(event: PointerEvent<HTMLButtonElement>) {
    const drag = linkDrag.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    cancelLinkDrag();
    if (
      !drag.moved ||
      !canInsertLink ||
      activeEntry?.relativePath !== drag.sourcePath
    )
      return;
    const drop = linkDropPoint(event.clientX, event.clientY);
    if (drop) onInsertLink(drag.entry, drop.position);
  }
  const [order, setOrder] = useState<WorkspaceFileOrder>("name");
  const [fileKind, setFileKind] = useState<WorkspaceFileKind>("all");
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [focusedPath, setFocusedPath] = useState<string | null>(null);
  const viewportElement = useRef<HTMLDivElement>(null);
  const pendingFocus = useRef<string | null>(null);
  const pendingRevealRowTop = useRef<number | null>(null);
  const typeAhead = useRef({ value: "", at: 0 });
  const [createKind, setCreateKind] = useState<"file" | "directory" | null>(
    null,
  );
  const [createPath, setCreatePath] = useState("");
  const [managedEntry, setManagedEntry] = useState<WorkspaceEntry | null>(null);
  const [destinationPath, setDestinationPath] = useState("");
  const [imageInspection, setImageInspection] =
    useState<WorkspaceImageInspection | null>(null);
  const [inspectingImages, setInspectingImages] = useState(false);
  const [consolidatingImages, setConsolidatingImages] = useState(false);
  const [consolidationPath, setConsolidationPath] = useState("assets");
  const [viewport, setViewport] = useState({
    scrollTop: 0,
    height: DEFAULT_VIEWPORT_HEIGHT,
  });
  const entries = useMemo(
    () =>
      deriveWorkspaceTree(
        workspace.entries,
        filter,
        fileKind,
        order,
        collapsed,
      ),
    [filter, fileKind, order, collapsed, workspace.entries],
  );
  const range = deriveVirtualRange(
    entries.length,
    viewport.scrollTop,
    viewport.height,
  );
  const visible = entries.slice(range.start, range.end);
  const selectedPath = entries.some(
    ({ entry }) => entry.relativePath === focusedPath,
  )
    ? focusedPath
    : entries[0]?.entry.relativePath;
  const selectedRowVisible = visible.some(
    ({ entry }) => entry.relativePath === selectedPath,
  );
  useLayoutEffect(() => {
    const element = viewportElement.current;
    if (hidden || !element || !pendingFocus.current) return;
    const row = [
      ...element.querySelectorAll<HTMLElement>("[data-workspace-path]"),
    ].find((element) => element.dataset.workspacePath === pendingFocus.current);
    if (row) {
      if (pendingRevealRowTop.current !== null) {
        const margin = Math.max(
          0,
          (element.clientHeight - WORKSPACE_ROW_HEIGHT) / 2,
        );
        element.scrollTop = Math.max(0, pendingRevealRowTop.current - margin);
        pendingRevealRowTop.current = null;
      }
      pendingFocus.current = null;
      row.focus({ preventScroll: true });
    }
  }, [entries, focusedPath, hidden, viewport]);

  function focusEntry(index: number) {
    const item = entries[Math.max(0, Math.min(index, entries.length - 1))];
    const element = viewportElement.current;
    if (!item || !element) return;
    pendingFocus.current = item.entry.relativePath;
    setFocusedPath(item.entry.relativePath);
    const top = index * WORKSPACE_ROW_HEIGHT;
    if (top < element.scrollTop) element.scrollTop = top;
    else if (
      top + WORKSPACE_ROW_HEIGHT >
      element.scrollTop + element.clientHeight
    )
      element.scrollTop = top + WORKSPACE_ROW_HEIGHT - element.clientHeight;
    setViewport({
      scrollTop: element.scrollTop,
      height: element.clientHeight || DEFAULT_VIEWPORT_HEIGHT,
    });
    const row = [
      ...element.querySelectorAll<HTMLElement>("[data-workspace-path]"),
    ].find(
      (candidate) =>
        candidate.dataset.workspacePath === item.entry.relativePath,
    );
    if (row) {
      pendingFocus.current = null;
      row.focus({ preventScroll: true });
    }
  }

  function toggleDirectory(entry: WorkspaceEntry) {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(entry.relativePath)) next.delete(entry.relativePath);
      else next.add(entry.relativePath);
      return next;
    });
    setFocusedPath(entry.relativePath);
    pendingFocus.current = entry.relativePath;
  }

  function handleTreeKey(event: KeyboardEvent<HTMLDivElement>, index: number) {
    if (
      busy ||
      (event.target as HTMLElement).closest(".workspace-file-manage-button")
    )
      return;
    const entry = entries[index]!.entry;
    if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
      event.preventDefault();
      focusEntry(
        event.key === "Home"
          ? 0
          : event.key === "End"
            ? entries.length - 1
            : index + (event.key === "ArrowDown" ? 1 : -1),
      );
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      if (entry.kind === "directory") {
        if (
          collapsed.has(entry.relativePath) &&
          !filter.trim() &&
          fileKind === "all"
        )
          toggleDirectory(entry);
        else if (
          entries[index + 1]?.entry.relativePath.startsWith(
            `${entry.relativePath}/`,
          )
        )
          focusEntry(index + 1);
      }
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      if (
        entry.kind === "directory" &&
        !collapsed.has(entry.relativePath) &&
        !filter.trim() &&
        fileKind === "all"
      )
        toggleDirectory(entry);
      else {
        const parent = entry.relativePath.slice(
          0,
          entry.relativePath.lastIndexOf("/"),
        );
        const parentIndex = entries.findIndex(
          ({ entry }) => entry.relativePath === parent,
        );
        if (parentIndex >= 0) focusEntry(parentIndex);
      }
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (entry.kind === "directory") toggleDirectory(entry);
      else if (isMarkdownEntry(entry)) onOpen(entry);
    } else if (event.key === "F2") {
      event.preventDefault();
      setManagedEntry(entry);
      setDestinationPath(entry.relativePath);
    } else if (
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey &&
      !event.nativeEvent.isComposing &&
      event.key.length === 1
    ) {
      const now = event.timeStamp;
      const character = event.key.toLocaleLowerCase();
      const previous =
        now - typeAhead.current.at < 1000 ? typeAhead.current.value : "";
      const query = previous === character ? character : previous + character;
      typeAhead.current = { value: query, at: now };
      for (let offset = 1; offset <= entries.length; offset++) {
        const next = (index + offset) % entries.length;
        if (entries[next]!.entry.name.toLocaleLowerCase().startsWith(query)) {
          event.preventDefault();
          focusEntry(next);
          break;
        }
      }
    }
  }

  function revealEntry(entry: WorkspaceEntry) {
    let index = entries.findIndex(
      (row) => row.entry.relativePath === entry.relativePath,
    );
    if (index < 0) {
      const expanded = new Set(
        [...collapsed].filter(
          (path) => !entry.relativePath.startsWith(`${path}/`),
        ),
      );
      // Compute the unfiltered index before rendering the distant virtual row.
      const rows = deriveWorkspaceTree(
        workspace.entries,
        "",
        "all",
        order,
        expanded,
      );
      index = rows.findIndex(
        (row) => row.entry.relativePath === entry.relativePath,
      );
      if (index < 0) return;
      setFilter("");
      setFileKind("all");
      setCollapsed(expanded);
    }
    const rowTop = index * WORKSPACE_ROW_HEIGHT;
    const top = Math.max(0, rowTop - viewport.height / 2);
    setFocusedPath(entry.relativePath);
    pendingFocus.current = entry.relativePath;
    pendingRevealRowTop.current = rowTop;
    setViewport((current) => ({ ...current, scrollTop: top }));
  }
  useImperativeHandle(revealRef, () => ({ revealEntry }));
  const activeManagedEntry =
    managedEntry === null
      ? null
      : (workspace.entries.find(
          (entry) =>
            entry.kind === managedEntry.kind &&
            entry.relativePath === managedEntry.relativePath,
        ) ?? null);

  function handleScroll(event: UIEvent<HTMLDivElement>) {
    setViewport({
      scrollTop: event.currentTarget.scrollTop,
      height: event.currentTarget.clientHeight || DEFAULT_VIEWPORT_HEIGHT,
    });
  }

  async function submitCreation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const relativePath = createPath.trim();
    if (createKind === null || relativePath === "" || busy) return;
    const created =
      createKind === "file"
        ? await onCreateFile(relativePath)
        : await onCreateDirectory(relativePath);
    if (created) {
      setCreateKind(null);
      setCreatePath("");
    }
  }

  async function submitMove(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const destination = destinationPath.trim();
    if (activeManagedEntry === null || destination === "" || busy) return;
    if (await onMove(activeManagedEntry, destination)) {
      setManagedEntry(null);
      setDestinationPath("");
    }
  }

  async function copyManagedEntry() {
    const destination = destinationPath.trim();
    if (activeManagedEntry === null || destination === "" || busy) return;
    if (await onCopy(activeManagedEntry, destination)) {
      setManagedEntry(null);
      setDestinationPath("");
    }
  }

  async function copyManagedImageWithReferences() {
    const destination = destinationPath.trim();
    if (
      activeManagedEntry === null ||
      !isImageEntry(activeManagedEntry) ||
      destination === "" ||
      busy
    ) {
      return;
    }
    if (await onCopyImageWithReferences(activeManagedEntry, destination)) {
      setManagedEntry(null);
      setDestinationPath("");
    }
  }

  async function deleteManagedEntry() {
    if (activeManagedEntry === null || busy) return;
    if (await onDelete(activeManagedEntry)) {
      setManagedEntry(null);
      setDestinationPath("");
    }
  }

  async function submitImageConsolidation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const destination = consolidationPath.trim();
    if (destination === "" || busy) return;
    if (await onConsolidateImages(destination)) {
      setConsolidatingImages(false);
    }
  }

  return (
    <aside
      id="workspace-files"
      className="workspace-files"
      aria-label="工作区文件"
      hidden={hidden}
      tabIndex={-1}
      onKeyDown={(event) => {
        if (
          onDismissOverlay &&
          event.key === "Escape" &&
          !event.defaultPrevented &&
          !isImeComposing(event.nativeEvent)
        ) {
          event.preventDefault();
          event.stopPropagation();
          onDismissOverlay();
        }
      }}
    >
      <div className="workspace-files-heading">
        <div>
          <strong>{workspace.name}</strong>
          <span title={workspace.root}>{entries.length} 个条目</span>
        </div>
        <div>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setCreateKind("file");
              setCreatePath("");
            }}
          >
            新建文档
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setCreateKind("directory");
              setCreatePath("");
            }}
          >
            新建文件夹
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void onImportImage()}
          >
            导入图片
          </button>
          <button
            type="button"
            disabled={busy || inspectingImages}
            onClick={() => {
              setInspectingImages(true);
              void onInspectImages()
                .then((inspection) => {
                  if (inspection !== null) setImageInspection(inspection);
                })
                .finally(() => setInspectingImages(false));
            }}
          >
            {inspectingImages ? "正在检查…" : "检查图片"}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setConsolidatingImages(true);
              setConsolidationPath("assets");
            }}
          >
            归拢图片
          </button>
          <button type="button" disabled={busy} onClick={onRefresh}>
            刷新
          </button>
          <button type="button" disabled={busy} onClick={onSwitchFolder}>
            切换文件夹
          </button>
          <button
            type="button"
            disabled={busy || !activeEntry}
            onClick={() => activeEntry && revealEntry(activeEntry)}
          >
            定位当前文件
          </button>
          <button type="button" disabled={busy} onClick={onClose}>
            关闭
          </button>
        </div>
      </div>
      <WorkspaceDiscovery
        workspace={workspace}
        disabled={busy}
        searchAvailable={searchAvailable}
        searchFocusRequest={searchFocusRequest}
        searchPhase={searchPhase}
        searchMatches={searchMatches}
        searchTruncated={searchTruncated}
        onOpen={onOpen}
        onOpenMatch={onOpenSearchMatch}
        onStartSearch={onStartSearch}
        onCancelSearch={onCancelSearch}
        onExitSearch={onExitSearch}
      />
      {createKind === null ? null : (
        <form
          className="workspace-file-create"
          onSubmit={(event) => void submitCreation(event)}
        >
          <label>
            <span>
              {createKind === "file"
                ? "新建 Markdown 相对路径"
                : "新建文件夹相对路径"}
            </span>
            <input
              autoFocus
              required
              value={createPath}
              placeholder={
                createKind === "file" ? "文档/新笔记.md" : "文档/新目录"
              }
              onChange={(event) => setCreatePath(event.currentTarget.value)}
            />
          </label>
          <div>
            <button type="submit" disabled={busy || createPath.trim() === ""}>
              创建
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setCreateKind(null);
                setCreatePath("");
              }}
            >
              取消
            </button>
          </div>
        </form>
      )}
      {!consolidatingImages ? null : (
        <form
          className="workspace-file-create"
          onSubmit={(event) => void submitImageConsolidation(event)}
        >
          <label>
            <span>图片归拢目录</span>
            <input
              autoFocus
              required
              value={consolidationPath}
              placeholder="assets"
              onChange={(event) =>
                setConsolidationPath(event.currentTarget.value)
              }
            />
          </label>
          <div>
            <button
              type="submit"
              disabled={busy || consolidationPath.trim() === ""}
            >
              预览并归拢
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setConsolidatingImages(false)}
            >
              取消
            </button>
          </div>
        </form>
      )}
      {activeManagedEntry === null ? null : (
        <form
          className="workspace-file-manage"
          onSubmit={(event) => void submitMove(event)}
        >
          <strong title={activeManagedEntry.relativePath}>
            操作：{activeManagedEntry.relativePath}
          </strong>
          <label>
            <span>目标相对路径</span>
            <input
              autoFocus
              required
              value={destinationPath}
              placeholder={activeManagedEntry.relativePath}
              onChange={(event) =>
                setDestinationPath(event.currentTarget.value)
              }
            />
          </label>
          <div>
            {activeManagedEntry.kind === "file" &&
            isMarkdownEntry(activeManagedEntry) ? (
              <button
                type="button"
                disabled={
                  !canInsertLink ||
                  activeManagedEntry.relativePath === activeEntry?.relativePath
                }
                onClick={() => {
                  if (onInsertLink(activeManagedEntry)) {
                    setManagedEntry(null);
                    setDestinationPath("");
                  }
                }}
              >
                插入链接到当前文档
              </button>
            ) : null}
            <button
              type="submit"
              disabled={busy || destinationPath.trim() === ""}
            >
              移动 / 重命名
            </button>
            <button
              type="button"
              disabled={busy || destinationPath.trim() === ""}
              onClick={() => void copyManagedEntry()}
            >
              复制
            </button>
            {isImageEntry(activeManagedEntry) ? (
              <button
                type="button"
                disabled={busy || destinationPath.trim() === ""}
                onClick={() => void copyManagedImageWithReferences()}
              >
                复制并切换引用
              </button>
            ) : null}
            <button
              type="button"
              disabled={busy}
              onClick={() => void deleteManagedEntry()}
            >
              移到回收站
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setManagedEntry(null);
                setDestinationPath("");
              }}
            >
              取消
            </button>
          </div>
        </form>
      )}
      {imageInspection === null ? null : (
        <section
          className="workspace-image-issues"
          aria-label="图片引用检查结果"
        >
          <div>
            <strong>
              {imageInspection.issues.length === 0
                ? "未发现失效图片引用"
                : `${imageInspection.issues.length} 个图片引用问题`}
            </strong>
            {imageInspection.truncated ? <span>结果已达到上限</span> : null}
            <button
              type="button"
              onClick={() => setImageInspection(null)}
              aria-label="关闭图片引用检查结果"
            >
              ×
            </button>
          </div>
          {imageInspection.issues.length === 0 ? null : (
            <ul>
              {imageInspection.issues.map((issue) => (
                <li
                  key={`${issue.documentRelativePath}:${issue.line}:${issue.column}:${issue.target}`}
                >
                  <button
                    type="button"
                    disabled={busy}
                    title={issue.reason}
                    onClick={() => onOpenImageIssue(issue)}
                  >
                    <span>
                      {issue.documentRelativePath}:{issue.line}:{issue.column}
                    </span>
                    <code>{issue.target}</code>
                    <small>{issue.reason}</small>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      <label className="workspace-file-filter">
        <span>筛选工作区文件</span>
        <input
          type="search"
          value={filter}
          placeholder="筛选路径…"
          onChange={(event) => {
            setFilter(event.currentTarget.value);
            if (viewportElement.current) viewportElement.current.scrollTop = 0;
            setViewport((current) => ({ ...current, scrollTop: 0 }));
          }}
        />
      </label>
      <div className="workspace-file-view-options">
        <label>
          排序
          <select
            aria-label="文件排序"
            value={order}
            onChange={(event) => {
              setOrder(event.currentTarget.value as WorkspaceFileOrder);
              if (viewportElement.current)
                viewportElement.current.scrollTop = 0;
              setViewport((current) => ({ ...current, scrollTop: 0 }));
            }}
          >
            <option value="name">名称升序</option>
            <option value="name-desc">名称降序</option>
            <option value="size">文件大小</option>
          </select>
        </label>
        <label>
          类型
          <select
            aria-label="文件类型"
            value={fileKind}
            onChange={(event) => {
              setFileKind(event.currentTarget.value as WorkspaceFileKind);
              if (viewportElement.current)
                viewportElement.current.scrollTop = 0;
              setViewport((current) => ({ ...current, scrollTop: 0 }));
            }}
          >
            <option value="all">全部文件</option>
            <option value="markdown">Markdown</option>
            <option value="image">图片</option>
          </select>
        </label>
      </div>
      {entries.length === 0 ? (
        <p className="workspace-files-empty">没有匹配的文件</p>
      ) : (
        <div
          ref={viewportElement}
          className="workspace-file-viewport"
          role="tree"
          aria-label={`${workspace.name} 文件树`}
          tabIndex={selectedRowVisible ? -1 : 0}
          onFocus={(event) => {
            if (event.target === event.currentTarget) {
              focusEntry(
                Math.floor(
                  event.currentTarget.scrollTop / WORKSPACE_ROW_HEIGHT,
                ),
              );
            }
          }}
          onScroll={handleScroll}
        >
          <div
            className="workspace-file-spacer"
            style={{ height: `${entries.length * WORKSPACE_ROW_HEIGHT}px` }}
          >
            {visible.map(
              ({ entry, level, position, siblings }, visibleIndex) => {
                const index = range.start + visibleIndex;
                const markdown =
                  entry.kind === "file" && isMarkdownEntry(entry);
                return (
                  <div
                    className="workspace-file-row"
                    key={`${entry.kind}:${entry.relativePath}`}
                    role="treeitem"
                    data-workspace-path={entry.relativePath}
                    tabIndex={selectedPath === entry.relativePath ? 0 : -1}
                    aria-label={entry.relativePath}
                    aria-level={level}
                    aria-posinset={position}
                    aria-setsize={siblings}
                    aria-expanded={
                      entry.kind === "directory"
                        ? Boolean(
                            filter.trim() ||
                            fileKind !== "all" ||
                            !collapsed.has(entry.relativePath),
                          )
                        : undefined
                    }
                    aria-current={entry === activeEntry ? "page" : undefined}
                    onFocus={() => setFocusedPath(entry.relativePath)}
                    onKeyDown={(event) => handleTreeKey(event, index)}
                    style={{
                      top: `${index * WORKSPACE_ROW_HEIGHT}px`,
                      paddingLeft: `${8 + (level - 1) * 14}px`,
                    }}
                  >
                    <span aria-hidden="true">
                      {entry.kind === "directory"
                        ? collapsed.has(entry.relativePath) &&
                          !filter.trim() &&
                          fileKind === "all"
                          ? "▸"
                          : "▾"
                        : markdown
                          ? "#"
                          : "·"}
                    </span>
                    {entry.kind === "directory" ? (
                      <button
                        type="button"
                        tabIndex={-1}
                        disabled={busy}
                        className="workspace-file-label"
                        title={entry.relativePath}
                        onClick={() => toggleDirectory(entry)}
                      >
                        {entry.name}
                      </button>
                    ) : (
                      <button
                        className="workspace-file-open"
                        type="button"
                        tabIndex={-1}
                        disabled={busy || !markdown}
                        title={
                          markdown
                            ? entry.relativePath
                            : `${entry.relativePath}（当前只能打开 Markdown）`
                        }
                        onPointerDown={(event) => startLinkDrag(event, entry)}
                        onPointerMove={moveLinkDrag}
                        onPointerUp={dropWorkspaceLink}
                        onPointerCancel={cancelLinkDrag}
                        onLostPointerCapture={cancelLinkDrag}
                        onClick={(event) => {
                          const suppress =
                            event.detail > 0 &&
                            suppressFileClick.current === entry.relativePath;
                          suppressFileClick.current = null;
                          if (!suppress) onOpen(entry);
                        }}
                      >
                        {entry.name}
                      </button>
                    )}
                    <button
                      className="workspace-file-manage-button"
                      type="button"
                      tabIndex={-1}
                      disabled={busy}
                      aria-label={`管理 ${entry.name}`}
                      title={`移动、重命名或复制 ${entry.relativePath}`}
                      onClick={() => {
                        setManagedEntry(entry);
                        setDestinationPath(entry.relativePath);
                      }}
                    >
                      …
                    </button>
                  </div>
                );
              },
            )}
          </div>
        </div>
      )}
      {dragPreview ? (
        <>
          {dragPreview.drop ? (
            <span
              className="workspace-link-drop-caret"
              aria-hidden="true"
              style={{
                left: dragPreview.drop.left,
                top: dragPreview.drop.top,
                height: dragPreview.drop.height,
              }}
            />
          ) : null}
          <span
            className="workspace-link-drag-label"
            data-drop-ready={dragPreview.drop !== null}
            aria-hidden="true"
            style={{ left: dragPreview.x, top: dragPreview.y }}
          >
            {dragPreview.name}
          </span>
        </>
      ) : null}
    </aside>
  );
}
