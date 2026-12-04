import { history, redo, undo, isolateHistory } from "@codemirror/commands";
import { Compartment, EditorState, type Transaction } from "@codemirror/state";
import { expect, it } from "vitest";
import { getEditorHistoryState } from "./editor-history.js";
import { createSourceEditorState } from "./source-editor.js";

it("tracks real grouped history, branching and retained CRLF text", () => {
  let state = createSourceEditorState({
    text: "中文\r\n😀",
    lineSeparator: "\r\n",
  });
  const dispatch = (transaction: Transaction) => {
    state = transaction.state;
  };
  expect(getEditorHistoryState(state)).toEqual({
    canUndo: false,
    canRedo: false,
  });
  dispatch(
    state.update({
      changes: { from: 2, insert: "一" },
      annotations: isolateHistory.of("full"),
    }),
  );
  dispatch(
    state.update({
      changes: { from: 3, insert: "二" },
      annotations: isolateHistory.of("full"),
    }),
  );
  expect(undo({ state, dispatch })).toBe(true);
  expect(state.sliceDoc()).toBe("中文一\r\n😀");
  expect(getEditorHistoryState(state)).toEqual({
    canUndo: true,
    canRedo: true,
  });
  expect(redo({ state, dispatch })).toBe(true);
  expect(state.sliceDoc()).toBe("中文一二\r\n😀");
  expect(getEditorHistoryState(state)).toEqual({
    canUndo: true,
    canRedo: false,
  });
  expect(undo({ state, dispatch })).toBe(true);
  dispatch(state.update({ changes: { from: 3, insert: "新" } }));
  expect(redo({ state, dispatch })).toBe(false);
  expect(state.sliceDoc()).toBe("中文一新\r\n😀");
  expect(getEditorHistoryState(state)).toEqual({
    canUndo: true,
    canRedo: false,
  });
});

it("does not expose retained history when the state becomes read-only", () => {
  const access = new Compartment();
  let state = EditorState.create({
    doc: "原文",
    extensions: [history(), access.of(EditorState.readOnly.of(false))],
  });
  const dispatch = (transaction: Transaction) => {
    state = transaction.state;
  };
  state = state.update({ changes: { from: 2, insert: "改动" } }).state;
  state = state.update({
    changes: { from: 0, insert: "第二步" },
    annotations: isolateHistory.of("full"),
  }).state;
  expect(undo({ state, dispatch })).toBe(true);
  expect(getEditorHistoryState(state)).toEqual({
    canUndo: true,
    canRedo: true,
  });
  state = state.update({
    effects: access.reconfigure(EditorState.readOnly.of(true)),
  }).state;
  expect(getEditorHistoryState(state)).toEqual({
    canUndo: false,
    canRedo: false,
  });
});
