import { history, isolateHistory, redo, undo } from "@codemirror/commands";
import { EditorState, Text, Transaction } from "@codemirror/state";
import { describe, expect, it, vi } from "vitest";
import {
  captureSourceSavePoint,
  createSavedDocumentState,
  createSourceSavePoint,
  getSourceSavePointStatus,
  recordSourceSavePoint,
  type SourceEditorSavePoint,
} from "./saved-document-state.js";

function document(text = "中文🙂\n", initiallyDirty = false) {
  let state = EditorState.create({
    doc: text,
    extensions: [history(), createSavedDocumentState(initiallyDirty)],
  });
  const dispatch = (transaction: ReturnType<EditorState["update"]>) => {
    state = transaction.state;
  };
  return {
    get state() {
      return state;
    },
    get clean() {
      return getSourceSavePointStatus(state);
    },
    edit(from: number, to: number, insert: string, inHistory = true) {
      dispatch(
        state.update({
          changes: { from, to, insert },
          annotations: [
            Transaction.userEvent.of("input.type"),
            ...(inHistory ? [] : [Transaction.addToHistory.of(false)]),
          ],
        }),
      );
    },
    capture() {
      dispatch(
        state.update({
          annotations: [
            isolateHistory.of("full"),
            Transaction.addToHistory.of(false),
          ],
        }),
      );
      return captureSourceSavePoint(state);
    },
    saved(point: SourceEditorSavePoint) {
      dispatch(
        state.update({
          effects: recordSourceSavePoint.of(point),
          annotations: Transaction.addToHistory.of(false),
        }),
      );
    },
    undo: () => undo({ state, dispatch }),
    redo: () => redo({ state, dispatch }),
  };
}
describe("canonical saved document snapshots", () => {
  it("recognizes opened source after undo and keeps redo dirty", () => {
    const doc = document();
    doc.edit(doc.state.doc.length, doc.state.doc.length, "x");
    expect(doc.clean).toBe(false);
    expect(doc.undo()).toBe(true);
    expect(doc.state.doc.toString()).toBe("中文🙂\n");
    expect(doc.clean).toBe(true);
    expect(doc.redo()).toBe(true);
    expect(doc.clean).toBe(false);
  });
  it("recognizes exact source restored by replacement without relying on history identity", () => {
    const doc = document("abcd");
    doc.edit(3, 4, "X");
    expect(doc.clean).toBe(false);
    doc.edit(3, 4, "d");
    expect(doc.clean).toBe(true);
  });
  it("keeps a save point reachable between adjacent typing groups", () => {
    const doc = document("O");
    doc.edit(1, 1, "A");
    const point = doc.capture();
    doc.saved(point);
    doc.edit(2, 2, "B");
    expect(doc.undo()).toBe(true);
    expect(doc.state.doc.toString()).toBe("OA");
    expect(doc.clean).toBe(true);
    expect(doc.undo()).toBe(true);
    expect(doc.state.doc.toString()).toBe("O");
    expect(doc.clean).toBe(false);
    expect(doc.redo()).toBe(true);
    expect(doc.clean).toBe(true);
  });
  it("records the captured source, leaving newer changes dirty", () => {
    const doc = document("O");
    doc.edit(1, 1, "A");
    const point = doc.capture();
    doc.edit(2, 2, "B");
    doc.saved(point);
    expect(doc.clean).toBe(false);
    doc.undo();
    expect(doc.state.doc.toString()).toBe("OA");
    expect(doc.clean).toBe(true);
  });
  it("reclassifies an undo performed before save acknowledgement", () => {
    const doc = document("O");
    doc.edit(1, 1, "A");
    const point = doc.capture();
    doc.undo();
    expect(doc.clean).toBe(true);
    doc.saved(point);
    expect(doc.clean).toBe(false);
    doc.redo();
    expect(doc.clean).toBe(true);
  });
  it("does not commit a captured point when saving fails or is cancelled", () => {
    const doc = document("O");
    doc.edit(1, 1, "A");
    doc.capture();
    expect(doc.clean).toBe(false);
    doc.undo();
    expect(doc.clean).toBe(true);
  });
  it("does not treat an initial recovered draft as saved", () => {
    const doc = document("draft", true);
    doc.edit(5, 5, "x");
    doc.undo();
    expect(doc.clean).toBe(false);
    doc.saved(doc.capture());
    expect(doc.clean).toBe(true);
    doc.edit(5, 5, "x");
    doc.undo();
    expect(doc.clean).toBe(true);
  });
  it("does not confuse an undo mapped through non-history changes with a saved source", () => {
    const doc = document("O");
    doc.edit(1, 1, "A");
    doc.edit(0, 0, "X", false);
    doc.undo();
    expect(doc.state.doc.toString()).toBe("XO");
    expect(doc.clean).toBe(false);
  });
  it("keeps snapshots independent and portable across editor remounts", () => {
    const first = document("first"),
      second = document("second");
    const point = first.capture();
    first.edit(0, 5, "changed");
    second.saved(point);
    expect(second.clean).toBe(false);
    second.edit(0, 6, "first");
    expect(second.clean).toBe(true);
    expect(first.clean).toBe(false);
  });
  it.each(["", "中文🙂\n", "中文🙂\r\n尾段\r\n"])(
    "normalizes a pending text snapshot without losing final newline: %j",
    (text) => {
      const canonical = text.replaceAll("\r\n", "\n");
      const doc = document(canonical, true);
      doc.saved(createSourceSavePoint(text));
      expect(doc.clean).toBe(true);
      doc.edit(doc.state.doc.length, doc.state.doc.length, "x");
      expect(doc.clean).toBe(false);
    },
  );
  it("retains immutable Text snapshots without flattening a full document", () => {
    const doc = document("中文🙂 prose\n".repeat(10000));
    const stringify = vi.spyOn(Text.prototype, "toString");
    try {
      const point = doc.capture();
      doc.edit(doc.state.doc.length - 2, doc.state.doc.length - 1, "X");
      expect(doc.clean).toBe(false);
      doc.saved(point);
      doc.undo();
      expect(doc.clean).toBe(true);
      expect(stringify).not.toHaveBeenCalled();
    } finally {
      stringify.mockRestore();
    }
  });
});
