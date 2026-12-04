import { redoDepth, undoDepth } from "@codemirror/commands";
import type { EditorState } from "@codemirror/state";
import { ViewPlugin, type EditorView } from "@codemirror/view";

export interface EditorHistoryState {
  readonly canUndo: boolean;
  readonly canRedo: boolean;
}

export function getEditorHistoryState(state: EditorState): EditorHistoryState {
  return {
    canUndo: !state.readOnly && undoDepth(state) > 0,
    canRedo: !state.readOnly && redoDepth(state) > 0,
  };
}

class HistoryTracker {
  private listener: ((state: EditorHistoryState) => void) | null = null;
  private previous: EditorHistoryState | null = null;

  constructor(private readonly view: EditorView) {}

  setListener(listener: ((state: EditorHistoryState) => void) | null) {
    this.listener = listener;
    this.previous = null;
    this.refresh();
  }

  update() {
    this.refresh();
  }

  private refresh() {
    if (!this.listener) return;
    const next = getEditorHistoryState(this.view.state);
    if (
      next.canUndo !== this.previous?.canUndo ||
      next.canRedo !== this.previous?.canRedo
    ) {
      this.previous = next;
      this.listener(next);
    }
  }
}

export const historyTrackerPlugin = ViewPlugin.fromClass(HistoryTracker);
