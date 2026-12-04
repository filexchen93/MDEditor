import { describe, expect, it } from "vitest";
import {
  createUntitledSession,
  isDirty,
  recordEdit,
  recordSave,
} from "./session.js";

describe("save point edit metadata", () => {
  it("marks an exact saved-source match clean without rewinding revisions or metadata", () => {
    const initial = {
      ...createUntitledSession("BOM"),
      path: "C:/中文.md",
      diskFingerprint: "disk",
      encoding: "utf-8-bom" as const,
      lineEnding: "\r\n" as const,
    };
    const dirty = recordEdit(initial, "changed");
    const restored = recordEdit(dirty, {
      hasFinalNewline: true,
      atSavePoint: true,
    });
    expect(isDirty(restored)).toBe(false);
    expect(restored).toMatchObject({
      currentRevision: 2,
      savedRevision: 2,
      encoding: "utf-8-bom",
      lineEnding: "\r\n",
      path: "C:/中文.md",
      diskFingerprint: "disk",
      hasFinalNewline: true,
    });
  });
  it("keeps redo away from an acknowledged save point dirty", () => {
    const clean = recordEdit(recordEdit(createUntitledSession("id"), "a"), {
      hasFinalNewline: false,
      atSavePoint: true,
    });
    const redo = recordEdit(clean, {
      hasFinalNewline: false,
      atSavePoint: false,
    });
    expect(redo.currentRevision).toBe(3);
    expect(redo.savedRevision).toBe(2);
    expect(isDirty(redo)).toBe(true);
  });
  it("retains conservative legacy behavior when no snapshot comparison is supplied", () => {
    const saved = recordSave(
      recordEdit(createUntitledSession("id"), "a"),
      "disk",
    );
    expect(isDirty(recordEdit(saved, "a"))).toBe(true);
    expect(isDirty(recordEdit(saved, { hasFinalNewline: false }))).toBe(true);
  });
  it("does not allow an edit callback to change a read-only session", () => {
    const initial = { ...createUntitledSession("id"), readOnly: true };
    expect(
      recordEdit(initial, { hasFinalNewline: true, atSavePoint: true }),
    ).toBe(initial);
  });
});
