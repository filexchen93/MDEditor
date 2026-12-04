import type {
  OpenedWorkspace,
  WorkspaceEntry,
} from "@mdeditor/document-session";
import { isMarkdownPath } from "./workspace-search-model.js";

export const WORKSPACE_ROW_HEIGHT = 30;
const OVERSCAN = 8;

export interface VirtualRange {
  readonly start: number;
  readonly end: number;
}

export function deriveVirtualRange(
  itemCount: number,
  scrollTop: number,
  viewportHeight: number,
): VirtualRange {
  const safeCount = Math.max(0, itemCount);
  const firstVisible = Math.floor(
    Math.max(0, scrollTop) / WORKSPACE_ROW_HEIGHT,
  );
  const visibleCount = Math.ceil(
    Math.max(WORKSPACE_ROW_HEIGHT, viewportHeight) / WORKSPACE_ROW_HEIGHT,
  );
  return {
    start: Math.max(0, firstVisible - OVERSCAN),
    end: Math.min(safeCount, firstVisible + visibleCount + OVERSCAN),
  };
}

export function filterWorkspaceEntries(
  entries: readonly WorkspaceEntry[],
  query: string,
): readonly WorkspaceEntry[] {
  const normalized = query.trim().toLocaleLowerCase();
  if (normalized === "") return entries;
  return entries.filter((entry) =>
    entry.relativePath.toLocaleLowerCase().includes(normalized),
  );
}

export type WorkspaceFileOrder = "name" | "name-desc" | "size";
export type WorkspaceFileKind = "all" | "markdown" | "image";
export interface WorkspaceTreeItem {
  readonly entry: WorkspaceEntry;
  readonly level: number;
  readonly position: number;
  readonly siblings: number;
}

export function workspaceRelativeDocumentPath(
  root: string,
  path: string | null,
): string | null {
  if (!path) return null;
  const prefix = `${root.replace(/\\/gu, "/").replace(/\/+$/u, "")}/`;
  const normalized = path.replace(/\\/gu, "/");
  const windows = /^[a-z]:|^\/\//iu.test(prefix);
  if (
    !(windows
      ? normalized.toLowerCase().startsWith(prefix.toLowerCase())
      : normalized.startsWith(prefix))
  )
    return null;
  return normalized.slice(prefix.length);
}

export function findWorkspaceDocumentEntry(
  workspace: OpenedWorkspace | null,
  path: string | null,
): WorkspaceEntry | undefined {
  if (!workspace) return undefined;
  const relative = workspaceRelativeDocumentPath(workspace.root, path);
  if (!relative) return undefined;
  return findWorkspaceFile(workspace, relative);
}

function findWorkspaceFile(workspace: OpenedWorkspace, relative: string) {
  const exact = workspace.entries.find(
    (entry) => entry.kind === "file" && entry.relativePath === relative,
  );
  if (exact || !/^[a-z]:|^[\\/]{2}/iu.test(workspace.root)) return exact;
  const folded = relative.toLowerCase();
  let match: WorkspaceEntry | undefined;
  for (const entry of workspace.entries) {
    if (entry.kind !== "file" || entry.relativePath.toLowerCase() !== folded)
      continue;
    if (match) return undefined;
    match = entry;
  }
  return match;
}

/** Interpret a Markdown address using only the current workspace's index. */
export function findWorkspaceLinkDocument(
  workspace: OpenedWorkspace,
  sourcePath: string,
  address: string,
): WorkspaceEntry | undefined {
  const value = address.trim();
  if (value.includes("?") || /^[a-z][a-z\d+.-]*:|^[\\/]/iu.test(value))
    return undefined;
  const path = value.split("#", 1)[0];
  if (!path) return undefined;
  const parts = sourcePath.split("/").slice(0, -1);
  for (const segment of path.split("/")) {
    let part: string;
    try {
      part = decodeURIComponent(segment);
    } catch {
      return undefined;
    }
    if (!part || /[\\/]/u.test(part)) return undefined;
    if (part === "..") {
      if (parts.pop() === undefined) return undefined;
    } else if (part !== ".") parts.push(part);
  }
  const relative = parts.join("/");
  return isMarkdownPath(relative)
    ? findWorkspaceFile(workspace, relative)
    : undefined;
}

/** Both paths come from the same workspace's file entries. */
export function relativeWorkspaceDocumentLink(
  sourcePath: string,
  targetPath: string,
): string {
  const sourceDirectory = sourcePath.split("/").slice(0, -1);
  const destination = targetPath.split("/");
  let shared = 0;
  while (
    shared < sourceDirectory.length &&
    shared < destination.length - 1 &&
    sourceDirectory[shared] === destination[shared]
  )
    shared++;
  const components = sourceDirectory.slice(shared).map(() => "..");
  for (const part of destination.slice(shared))
    components.push(
      encodeURIComponent(part).replace(
        /[!'()*]/gu,
        (character) => "%" + character.charCodeAt(0).toString(16).toUpperCase(),
      ),
    );
  return components.join("/");
}

export function workspaceDocumentLinkLabel(filename: string): string {
  const name = filename.replace(/[\r\n]+/gu, " ").trim();
  return name.replace(/\.[^.]+$/u, "").trim() || name;
}

/** Resolve a relative image target for comparison, without granting file access. */
export function workspaceImageReferenceMatches(
  documentRelativePath: string,
  imageRelativePath: string,
  target: string,
  caseInsensitive: boolean,
): boolean {
  let decoded: string;
  try {
    decoded = decodeURIComponent(target.split(/[?#]/u, 1)[0]!);
  } catch {
    return false;
  }
  if (/^[a-z][a-z\d+.-]*:|^[\\/]/iu.test(decoded)) return false;
  const parts = documentRelativePath.replaceAll("\\", "/").split("/");
  parts.pop();
  for (const part of decoded.replaceAll("\\", "/").split("/")) {
    if (part === "..") {
      if (parts.length === 0) return false;
      parts.pop();
    } else if (part !== "" && part !== ".") parts.push(part);
  }
  const path = parts.join("/");
  return caseInsensitive
    ? path.toLowerCase() === imageRelativePath.toLowerCase()
    : path === imageRelativePath;
}

export function deriveWorkspaceTree(
  entries: readonly WorkspaceEntry[],
  query: string,
  kind: WorkspaceFileKind,
  order: WorkspaceFileOrder,
  collapsed: ReadonlySet<string>,
): readonly WorkspaceTreeItem[] {
  const byPath = new Map(entries.map((entry) => [entry.relativePath, entry]));
  const selected = new Set<string>();
  const normalized = query.trim().toLocaleLowerCase();
  const filtering = normalized !== "" || kind !== "all";
  for (const entry of entries) {
    if (
      normalized &&
      !entry.relativePath.toLocaleLowerCase().includes(normalized)
    )
      continue;
    if (
      kind !== "all" &&
      (entry.kind !== "file" ||
        !(
          kind === "markdown"
            ? /\.(?:md|markdown|mdown|mkd)$/iu
            : /\.(?:avif|gif|jpe?g|png|webp)$/iu
        ).test(entry.name))
    )
      continue;
    selected.add(entry.relativePath);
    let parent = entry.relativePath;
    while (parent.includes("/")) {
      parent = parent.slice(0, parent.lastIndexOf("/"));
      if (byPath.get(parent)?.kind === "directory") selected.add(parent);
    }
  }
  const children = new Map<string, WorkspaceEntry[]>();
  for (const entry of entries) {
    if (!selected.has(entry.relativePath)) continue;
    const parentPath = entry.relativePath
      .slice(0, entry.relativePath.lastIndexOf("/") + 1)
      .replace(/\/$/u, "");
    const parent =
      byPath.get(parentPath)?.kind === "directory" ? parentPath : "";
    const group = children.get(parent) ?? [];
    group.push(entry);
    children.set(parent, group);
  }
  const collator = new Intl.Collator("zh-CN", {
    numeric: true,
    sensitivity: "base",
  });
  for (const group of children.values())
    group.sort((left, right) => {
      if (left.kind !== right.kind) return left.kind === "directory" ? -1 : 1;
      if (
        order === "size" &&
        left.kind === "file" &&
        left.bytes !== right.bytes
      )
        return (right.bytes ?? 0) - (left.bytes ?? 0);
      return (
        (order === "name-desc" ? -1 : 1) *
          collator.compare(left.name, right.name) ||
        collator.compare(left.relativePath, right.relativePath)
      );
    });
  const result: WorkspaceTreeItem[] = [];
  const visit = (parent: string, level: number) => {
    const group = children.get(parent) ?? [];
    group.forEach((entry, index) => {
      result.push({
        entry,
        level,
        position: index + 1,
        siblings: group.length,
      });
      if (
        entry.kind === "directory" &&
        (filtering || !collapsed.has(entry.relativePath))
      )
        visit(entry.relativePath, level + 1);
    });
  };
  visit("", 1);
  return result;
}
