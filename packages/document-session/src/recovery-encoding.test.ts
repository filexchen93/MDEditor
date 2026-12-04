import { afterEach, describe, expect, it, vi } from "vitest";
import { serializeRecoverySnapshotAsync } from "./recovery-encoding.js";
import {
  createRecoverySnapshot,
  createWorkspaceRecoverySnapshot,
  parseRecoverySnapshot,
  serializeRecoverySnapshot,
} from "./recovery.js";
import { createUntitledSession, recordEdit } from "./session.js";

const date = new Date("2026-10-27T12:00:00.000Z");
const snapshot = (text: string) =>
  createRecoverySnapshot(
    text,
    recordEdit(createUntitledSession("中文🙂"), text),
    date,
  );

afterEach(() => vi.restoreAllMocks());

describe("cooperative recovery encoding", () => {
  it.each([
    "",
    "中文🙂\r\n\ufeff末行\n",
    '"\\\b\f\n\r\t\u0000\u001f\u2028\u2029',
    "\ud800 lone high \udfff lone low",
    "中文🙂e\u0301\r\n".repeat(6000),
    '\u0000\\"\n'.repeat(20000),
    String.fromCharCode(...Array.from({ length: 65536 }, (_, i) => i)),
  ])("matches the established JSON/UTF-8 bytes for sample %#", async (text) => {
    const original = snapshot(text);
    const expected = serializeRecoverySnapshot(original);
    const actual = await serializeRecoverySnapshotAsync(original);
    expect(actual).toEqual(expected);
    expect(parseRecoverySnapshot(actual)).toEqual(original);
  });

  for (const offset of [-2, -1, 0, 1, 2])
    for (const unit of ["🙂", "\ud800", "\udfff", "\\", '"', "\r\n"])
      it(`preserves ${JSON.stringify(unit)} at a 16Ki boundary ${offset}`, async () => {
        const original = snapshot(
          "a".repeat(16384 + offset) +
            unit +
            "中\ud800\ud800\udfff后文".repeat(1200),
        );
        expect(await serializeRecoverySnapshotAsync(original)).toEqual(
          serializeRecoverySnapshot(original),
        );
      });

  it("keeps workspace order, metadata, JSON property order and all source conventions", async () => {
    const documents = [
      { text: "\ufeff中文\r\n".repeat(9000), id: "first" },
      { text: "second\n".repeat(7000), id: "second" },
    ].map(({ text, id }) => ({
      session: {
        ...recordEdit(createUntitledSession(id), text),
        path: `C:\\中文 目录\\${id}.md`,
        encoding: "utf-8-bom" as const,
        lineEnding: "\r\n" as const,
        diskFingerprint: "保留指纹",
      },
      text,
    }));
    const normal = createWorkspaceRecoverySnapshot(documents, "second", date);
    const reordered = {
      documents: normal.documents,
      activeId: normal.activeId,
      capturedAt: normal.capturedAt,
      version: normal.version,
    };
    expect(await serializeRecoverySnapshotAsync(reordered)).toEqual(
      serializeRecoverySnapshot(reordered),
    );
    expect(
      parseRecoverySnapshot(await serializeRecoverySnapshotAsync(reordered)),
    ).toEqual(normal);
  });

  it("lets another task run before a large encoding completes", async () => {
    const original = snapshot("中文🙂\r\n".repeat(30000));
    let completed = false;
    const observation = new Promise<boolean>((resolve) => {
      setTimeout(() => resolve(completed), 0);
    });
    const result = serializeRecoverySnapshotAsync(original).then((bytes) => {
      completed = true;
      return bytes;
    });
    const completedBeforeTimer = await observation;
    const bytes = await result;
    expect(completedBeforeTimer).toBe(false);
    expect(bytes).toEqual(serializeRecoverySnapshot(original));
  });

  it("keeps allowing tasks during encoding when its work budget is exhausted", async () => {
    let clock = 0;
    vi.spyOn(performance, "now").mockImplementation(() => (clock += 9));
    let beats = 0;
    const heartbeat = setInterval(() => beats++, 1);
    try {
      const original = snapshot("中文🙂\r\n".repeat(7000));
      const actual = await serializeRecoverySnapshotAsync(original);
      expect(beats).toBeGreaterThan(2);
      expect(actual).toEqual(serializeRecoverySnapshot(original));
    } finally {
      clearInterval(heartbeat);
    }
  });

  it("captures the supplied snapshot before yielding to later edits", async () => {
    const text = "原文🙂\r\n".repeat(10000);
    const base = snapshot(text);
    const session = { ...base.documents[0]!.session };
    const documents = [{ session, text }];
    const original = { ...base, documents };
    const expected = serializeRecoverySnapshot(original);
    const pending = serializeRecoverySnapshotAsync(original);
    documents[0]!.text = "后来的原文";
    session.path = "C:\\后来的文件.md";
    original.activeId = "后来的活动文档";
    expect(await pending).toEqual(expected);
  });

  it("rejects an unserializable snapshot instead of producing partial bytes", async () => {
    const invalid = { ...snapshot("原文"), unexpected: 1n };
    await expect(serializeRecoverySnapshotAsync(invalid)).rejects.toThrow(
      TypeError,
    );
  });

  it("also yields for many small workspace drafts", async () => {
    const documents = Array.from({ length: 100 }, (_, index) => ({
      text: "小稿",
      session: recordEdit(createUntitledSession(`draft-${index}`), "小稿"),
    }));
    const original = createWorkspaceRecoverySnapshot(
      documents,
      "draft-0",
      date,
    );
    let completed = false;
    const observation = new Promise<boolean>((resolve) => {
      setTimeout(() => resolve(completed), 0);
    });
    const pending = serializeRecoverySnapshotAsync(original).then((bytes) => {
      completed = true;
      return bytes;
    });
    const completedBeforeTimer = await observation;
    expect(await pending).toEqual(serializeRecoverySnapshot(original));
    expect(completedBeforeTimer).toBe(false);
  });
});
