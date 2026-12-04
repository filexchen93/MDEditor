import { isolateHistory } from "@codemirror/commands";
import { ensureSyntaxTree } from "@codemirror/language";
import {
  EditorSelection,
  Text,
  type EditorState,
  type TransactionSpec,
} from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import {
  createSelectionInputTransaction,
  selectionInputEnabled,
} from "./selection-input.js";
import { dispatchSelectionDeletion } from "./selection-deletion-history.js";
import { typingStyleState } from "./typing-style.js";

export type WordDeletionPlan =
  | { readonly status: "none" | "pending" }
  | {
      readonly status: "ready";
      readonly semantic: boolean;
      readonly transaction: TransactionSpec;
    };

export function matchWordDeletionShortcut(
  event: Pick<
    KeyboardEvent,
    "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey"
  >,
  platform = typeof navigator === "undefined" ? "" : navigator.platform,
): boolean {
  return (
    event.key.toLowerCase() === "d" &&
    event.shiftKey &&
    !event.altKey &&
    (/Mac|iPhone|iPad|iPod/u.test(platform)
      ? event.metaKey && !event.ctrlKey
      : event.ctrlKey && !event.metaKey)
  );
}

/** Delete an existing selection, or the editor's word at each empty caret. */
export function prepareCurrentWordDeletion(
  state: EditorState,
): WordDeletionPlan {
  if (
    state.readOnly ||
    state.field(typingStyleState, false)?.composing ||
    state.field(typingStyleState, false)?.ending
  )
    return { status: "none" };
  const selection = EditorSelection.create(
    state.selection.ranges.map((range) =>
      range.empty ? (state.wordAt(range.head) ?? range) : range,
    ),
    state.selection.mainIndex,
  );
  if (selection.ranges.every((range) => range.empty)) return { status: "none" };
  const semantic = state.facet(selectionInputEnabled);
  // The retained edit can inspect container boundaries beyond the word.
  // Finish parsing before interpreting a missing retained plan as a raw edit.
  if (semantic && !ensureSyntaxTree(state, state.doc.length, 25))
    return { status: "pending" };
  const selected = state.update({ selection, filter: false }).state;
  const retained = semantic
    ? createSelectionInputTransaction(
        selected,
        selection.ranges.map(() => Text.empty),
        "cut",
      )
    : null;
  return {
    status: "ready",
    semantic,
    transaction: {
      ...(retained ?? selected.replaceSelection(Text.empty)),
      annotations: isolateHistory.of("full"),
      userEvent: "delete.cut.selection",
      scrollIntoView: true,
    },
  };
}

export function applyCurrentWordDeletion(
  view: EditorView,
  plan: Extract<WordDeletionPlan, { status: "ready" }>,
) {
  if (plan.semantic) dispatchSelectionDeletion(view, plan.transaction, true);
  else view.dispatch(plan.transaction);
}
