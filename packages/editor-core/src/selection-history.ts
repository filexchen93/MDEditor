import { StateEffect, type Transaction } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

export const recordLiteralSelection = StateEffect.define<void>();

/** History must replay the actual caret after literal scaffolding is inserted. */
export function dispatchEditorTransactions(
  transactions: readonly Transaction[],
  view: EditorView,
) {
  view.update(transactions);
  if (
    transactions.some(
      (transaction) =>
        transaction.docChanged &&
        transaction.effects.some((effect) => effect.is(recordLiteralSelection)),
    )
  )
    view.dispatch({
      selection: view.state.selection,
      userEvent: "select.literal-result",
    });
}
