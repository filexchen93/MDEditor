import { describe, expect, it, vi } from "vitest";
import { createUntitledSession } from "@mdeditor/document-session";
import {
  prepareOpenLinkSync,
  type OpenLinkSyncContext,
} from "./open-link-sync.js";
import type { WorkspaceTab } from "./workspace.js";

function fixture(mounted = true) {
  let text = "中文🙂\n[链接](old.md)\n";
  const tab: WorkspaceTab = {
    id: "one",
    session: {
      ...createUntitledSession("one"),
      path: "C:\\notes\\one.md",
      diskFingerprint: "before",
    },
  };
  const tabs = [tab];
  const host = { inert: false };
  const applyTextChange = vi.fn();
  const onPendingEdit = vi.fn();
  const onSynchronized = vi.fn();
  const context: OpenLinkSyncContext = {
    adapter: {
      readAuthorizedDocument: vi.fn(() =>
        Promise.resolve({
          path: tab.session.path!,
          diskFingerprint: "before",
          bytes: new TextEncoder().encode(
            `\uFEFF${text.replaceAll("\n", "\r\n")}`,
          ),
        }),
      ),
    },
    getTabs: () => tabs,
    editors: mounted
      ? new Map([
          [tab.id, { host, editor: { getText: () => text, applyTextChange } }],
        ])
      : new Map(),
    pendingTexts: new Map([[tab.id, text]]),
    onPendingEdit,
    onSynchronized,
  };
  return {
    context,
    tab,
    tabs,
    host,
    applyTextChange,
    onPendingEdit,
    onSynchronized,
    setText: (value: string) => {
      text = value;
    },
  };
}

describe("open-document link synchronization", () => {
  it("locks unrelated drafts without approving or rewriting them", async () => {
    const f = fixture();
    const draft = {
      ...f.tab,
      id: "draft",
      session: {
        ...f.tab.session,
        id: "draft",
        path: "C:\\draft.md",
        currentRevision: 1,
        savedRevision: 0,
      },
    };
    const host = { inert: false };
    const editors = new Map(f.context.editors);
    editors.set(draft.id, {
      editor: { getText: () => "草稿", applyTextChange: vi.fn() },
      host,
    });
    const context = { ...f.context, editors };
    const sync = await prepareOpenLinkSync(context, f.tabs, [...f.tabs, draft]);
    expect(host.inert).toBe(true);
    expect(sync.fingerprints).not.toHaveProperty("C:\\draft.md");
    expect(context.adapter.readAuthorizedDocument).toHaveBeenCalledTimes(1);
    sync.unlock();
    expect(host.inert).toBe(false);
  });
  it("approves BOM/CRLF disk bytes against LF editor text and applies one local transaction", async () => {
    const f = fixture();
    const sync = await prepareOpenLinkSync(f.context, f.tabs);
    expect(f.host.inert).toBe(true);
    expect(sync.fingerprints).toEqual({ "C:\\notes\\one.md": "before" });
    const update = {
      originalPath: f.tab.session.path!,
      path: "C:\\notes\\moved.md",
      diskFingerprint: "after",
      changes: [{ from: 10, to: 16, insert: "new.md" }],
    };
    sync.apply([update]);
    expect(f.applyTextChange).toHaveBeenCalledWith(
      update.changes,
      "input.links",
    );
    expect(f.onSynchronized).toHaveBeenCalledWith(f.tab.id, update);
    expect(f.onPendingEdit).not.toHaveBeenCalled();
    sync.unlock();
    sync.unlock();
    expect(f.host.inert).toBe(false);
  });

  it("rejects a queued edit during the disk read and unlocks the host", async () => {
    const f = fixture();
    vi.mocked(f.context.adapter.readAuthorizedDocument).mockImplementation(
      () => {
        f.setText("队列中的编辑");
        return Promise.resolve({
          path: f.tab.session.path!,
          diskFingerprint: "before",
          bytes: new TextEncoder().encode("中文🙂\n[链接](old.md)\n"),
        });
      },
    );
    await expect(prepareOpenLinkSync(f.context, f.tabs)).rejects.toThrow(
      "内容已变化",
    );
    expect(f.host.inert).toBe(false);
    expect(f.applyTextChange).not.toHaveBeenCalled();
  });

  it("refuses dirty and externally changed snapshots before a filesystem operation", async () => {
    const f = fixture();
    f.tabs[0] = { ...f.tab, session: { ...f.tab.session, currentRevision: 1 } };
    await expect(prepareOpenLinkSync(f.context, f.tabs)).rejects.toThrow(
      "未保存编辑",
    );
    expect(f.context.adapter.readAuthorizedDocument).not.toHaveBeenCalled();
    expect(f.host.inert).toBe(false);
    f.tabs[0] = f.tab;
    vi.mocked(f.context.adapter.readAuthorizedDocument).mockImplementation(() =>
      Promise.resolve({
        path: f.tab.session.path!,
        diskFingerprint: "external",
        bytes: new TextEncoder().encode("中文🙂\n[链接](old.md)\n"),
      }),
    );
    await expect(prepareOpenLinkSync(f.context, f.tabs)).rejects.toThrow(
      "内容已变化",
    );
    expect(f.host.inert).toBe(false);
  });

  it("rejects a session becoming read-only while its disk snapshot is being read", async () => {
    const f = fixture();
    vi.mocked(f.context.adapter.readAuthorizedDocument).mockImplementation(
      () => {
        f.tabs[0] = {
          ...f.tab,
          session: {
            ...f.tab.session,
            readOnly: true,
            readOnlyReason: "unsupported-encoding",
          },
        };
        return Promise.resolve({
          path: f.tab.session.path!,
          diskFingerprint: "before",
          bytes: new TextEncoder().encode("中文🙂\n[链接](old.md)\n"),
        });
      },
    );
    await expect(prepareOpenLinkSync(f.context, f.tabs)).rejects.toThrow(
      "内容已变化",
    );
    expect(f.host.inert).toBe(false);
    expect(f.applyTextChange).not.toHaveBeenCalled();
  });

  it("relocates unchanged pending documents without creating a text revision", async () => {
    const f = fixture(false);
    const sync = await prepareOpenLinkSync(f.context, f.tabs);
    const update = {
      originalPath: f.tab.session.path!,
      path: "C:\\archive\\one.md",
      diskFingerprint: "before",
      changes: [],
    };
    sync.apply([update]);
    expect(f.onPendingEdit).not.toHaveBeenCalled();
    expect(f.onSynchronized).toHaveBeenCalledWith(f.tab.id, update);
    expect(f.context.pendingTexts.get(f.tab.id)).toBe(
      "中文🙂\n[链接](old.md)\n",
    );
    sync.unlock();
  });
});
