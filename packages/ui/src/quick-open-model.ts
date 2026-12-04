import type {
  OpenedWorkspace,
  WorkspaceEntry,
} from "@mdeditor/document-session";
import { fuzzyScore, isMarkdownPath } from "./workspace-search-model.js";
import type { WorkspaceTab } from "./workspace.js";

interface QuickOpenLabel {
  readonly key: string;
  readonly name: string;
  readonly detail: string;
}

export type QuickOpenItem = QuickOpenLabel &
  (
    | { readonly kind: "tab"; readonly id: string }
    | { readonly kind: "recent"; readonly path: string }
    | {
        readonly kind: "workspace";
        readonly root: string;
        readonly entry: WorkspaceEntry;
      }
  );

function pathKey(path: string): string {
  const normalized = path.replaceAll("\\", "/");
  return /^(?:[a-z]:\/|\/\/)/iu.test(normalized)
    ? normalized.toLowerCase()
    : normalized;
}

function fileName(path: string): string {
  return path.split(/[\\/]/u).at(-1) || path;
}

export function collectQuickOpenItems(
  tabs: readonly WorkspaceTab[],
  recent: readonly string[],
  workspace: OpenedWorkspace | null,
): readonly QuickOpenItem[] {
  const items: QuickOpenItem[] = [];
  const seen = new Set<string>();
  const addPath = (path: string) => {
    const key = pathKey(path);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  };
  tabs.forEach(({ id, session: { path } }, index) => {
    if (path !== null && !addPath(path)) return;
    items.push({
      key: `tab:${id}`,
      kind: "tab",
      id,
      name: path === null ? `未命名 ${index + 1}` : fileName(path),
      detail: path ?? "",
    });
  });
  for (const path of recent) {
    if (!addPath(path)) continue;
    items.push({
      key: `recent:${path}`,
      kind: "recent",
      path,
      name: fileName(path),
      detail: path,
    });
  }
  if (workspace !== null) {
    const root = workspace.root.replace(/[\\/]+$/u, "");
    for (const entry of workspace.entries) {
      if (entry.kind !== "file" || !isMarkdownPath(entry.relativePath))
        continue;
      if (!addPath(`${root}/${entry.relativePath}`)) continue;
      items.push({
        key: `workspace:${workspace.root}:${entry.relativePath}`,
        kind: "workspace",
        root: workspace.root,
        entry,
        name: entry.name,
        detail: entry.relativePath,
      });
    }
  }
  return items;
}

export function searchQuickOpen(
  items: readonly QuickOpenItem[],
  query: string,
): readonly QuickOpenItem[] {
  const limit = 100;
  const needle = query.trim();
  if (needle === "") return items.slice(0, limit);
  const pathNeedle = needle.replaceAll("\\", "/");
  return items
    .flatMap((item) => {
      const name = fuzzyScore(item.name, needle);
      const path = fuzzyScore(item.detail.replaceAll("\\", "/"), pathNeedle);
      if (name === null && path === null) return [];
      return [{ item, score: Math.max(name ?? -Infinity, path ?? -Infinity) }];
    })
    .sort((left, right) => right.score - left.score)
    .slice(0, limit)
    .map(({ item }) => item);
}
