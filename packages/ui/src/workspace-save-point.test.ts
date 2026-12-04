import { describe, expect, it } from "vitest";
import { createUntitledSession, isDirty } from "@mdeditor/document-session";
import { createWorkspaceState, workspaceReducer } from "./workspace.js";

describe("workspace save snapshot acknowledgement", () => {
  it("keeps newer edits dirty after acknowledging an earlier snapshot", () => {
    let state = createWorkspaceState(createUntitledSession("id"));
    state = workspaceReducer(state, { type: "edit", id: "id", text: "A" });
    state = workspaceReducer(state, { type: "edit", id: "id", text: "AB" });
    state = workspaceReducer(state, {
      type: "save",
      id: "id",
      path: "C:/a.md",
      diskFingerprint: "A",
      revision: 1,
      atSavePoint: false,
    });
    expect(state.tabs[0]?.session).toMatchObject({
      currentRevision: 2,
      savedRevision: 1,
    });
    expect(isDirty(state.tabs[0]!.session)).toBe(true);
  });
  it("acknowledges the current source even if undo/redo advanced its revision", () => {
    let state = createWorkspaceState(createUntitledSession("id"));
    for (const text of ["A", "", "A"])
      state = workspaceReducer(state, { type: "edit", id: "id", text });
    state = workspaceReducer(state, {
      type: "save",
      id: "id",
      path: "C:/a.md",
      diskFingerprint: "A",
      revision: 1,
      atSavePoint: true,
    });
    expect(state.tabs[0]?.session).toMatchObject({
      currentRevision: 3,
      savedRevision: 3,
    });
    expect(isDirty(state.tabs[0]!.session)).toBe(false);
  });
  it("does not mark a different source clean when revision numbers collide after a reload", () => {
    let state = createWorkspaceState(createUntitledSession("id"));
    state = workspaceReducer(state, {
      type: "save",
      id: "id",
      path: "C:/a.md",
      diskFingerprint: "written",
      revision: 2,
      atSavePoint: false,
    });
    expect(state.tabs[0]?.session).toMatchObject({
      currentRevision: 3,
      savedRevision: 2,
      diskFingerprint: "written",
    });
    expect(isDirty(state.tabs[0]!.session)).toBe(true);
  });
  it("updates only the saved tab while preserving the active tab and other metadata", () => {
    let state = createWorkspaceState(createUntitledSession("one"));
    state = workspaceReducer(state, {
      type: "add",
      session: createUntitledSession("two"),
    });
    const other = state.tabs[1];
    state = workspaceReducer(state, {
      type: "save",
      id: "one",
      path: "C:/a.md",
      diskFingerprint: "written",
      revision: 0,
      atSavePoint: true,
    });
    expect(state.activeId).toBe("two");
    expect(state.tabs[1]).toBe(other);
    expect(isDirty(state.tabs[0]!.session)).toBe(false);
  });
});
