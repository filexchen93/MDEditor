import {
  decodeDocument,
  isDirty,
  normalizeLineEndings,
  type DocumentAdapter,
  type OpenDocumentLinkUpdate,
} from "@mdeditor/document-session";
import type { SourceEditor } from "@mdeditor/editor-core";
import type { WorkspaceTab } from "./workspace.js";

interface LinkEditor {
  readonly editor: Pick<SourceEditor, "getText" | "applyTextChange">;
  readonly host: { inert: boolean };
}

export interface OpenLinkSyncContext {
  readonly adapter: Pick<DocumentAdapter, "readAuthorizedDocument">;
  readonly getTabs: () => readonly WorkspaceTab[];
  readonly editors: ReadonlyMap<string, LinkEditor>;
  readonly pendingTexts: Map<string, string>;
  readonly onPendingEdit: (id: string, text: string) => void;
  readonly onSynchronized: (id: string, update: OpenDocumentLinkUpdate) => void;
}

export interface OpenLinkSync {
  readonly fingerprints: Readonly<Record<string, string>>;
  readonly apply: (updates: readonly OpenDocumentLinkUpdate[]) => void;
  readonly unlock: () => void;
}

/** Keep mounted editor history; only explicitly approved disk snapshots may be changed. */
export async function prepareOpenLinkSync(
  context: OpenLinkSyncContext,
  tabs: readonly WorkspaceTab[],
  tabsToLock: readonly WorkspaceTab[] = tabs,
): Promise<OpenLinkSync> {
  const locks: { host: LinkEditor["host"]; inert: boolean }[] = [];
  const unlock = () => {
    for (const { host, inert } of locks.splice(0)) host.inert = inert;
  };
  const snapshots = new Map<string, { id: string; text: string }>();
  const fingerprints: Record<string, string> = {};
  try {
    for (const tab of tabsToLock) {
      const mounted = context.editors.get(tab.id);
      if (mounted) {
        locks.push({ host: mounted.host, inert: mounted.host.inert });
        mounted.host.inert = true;
      }
    }
    for (const tab of tabs) {
      const current = context.getTabs().find(({ id }) => id === tab.id);
      if (
        !current ||
        isDirty(current.session) ||
        current.session.readOnly ||
        current.session.path === null ||
        current.session.diskFingerprint === null
      )
        throw new Error(
          "需要同步链接的打开文档有未保存编辑或为只读；请先保存并处理冲突后重试。",
        );
      const text =
        context.editors.get(current.id)?.editor.getText() ??
        context.pendingTexts.get(current.id);
      const disk = await context.adapter.readAuthorizedDocument(
        current.session.path,
      );
      const decoded = decodeDocument(disk.bytes, { id: current.id });
      const latest = context.getTabs().find(({ id }) => id === current.id);
      const latestText =
        context.editors.get(current.id)?.editor.getText() ??
        context.pendingTexts.get(current.id);
      if (
        text === undefined ||
        latestText !== text ||
        !latest ||
        isDirty(latest.session) ||
        latest.session.readOnly ||
        latest.session.diskFingerprint !== current.session.diskFingerprint ||
        latest.session.path !== current.session.path ||
        disk.diskFingerprint !== current.session.diskFingerprint ||
        decoded.session.readOnly ||
        normalizeLineEndings(decoded.text, "\n") !==
          normalizeLineEndings(text, "\n")
      )
        throw new Error(
          `“${current.session.path}”的内容已变化，请保存或处理磁盘冲突后重试。`,
        );
      snapshots.set(current.session.path, {
        id: current.id,
        text: normalizeLineEndings(text, "\n"),
      });
      fingerprints[current.session.path] = disk.diskFingerprint;
    }
  } catch (error) {
    unlock();
    throw error;
  }
  return {
    fingerprints,
    unlock,
    apply(updates) {
      for (const update of updates) {
        const snapshot = snapshots.get(update.originalPath);
        if (!snapshot) throw new Error("链接同步返回了未经批准的打开文档。");
        const mounted = context.editors.get(snapshot.id);
        if (update.changes.length > 0) {
          if (mounted) {
            mounted.editor.applyTextChange(update.changes, "input.links");
          } else {
            let text = snapshot.text;
            for (const change of [...update.changes].reverse())
              text =
                text.slice(0, change.from) +
                change.insert +
                text.slice(change.to);
            context.pendingTexts.set(snapshot.id, text);
            context.onPendingEdit(snapshot.id, text);
          }
        }
        context.onSynchronized(snapshot.id, update);
      }
    },
  };
}
