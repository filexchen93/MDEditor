import {
  EditorSelection,
  StateEffect,
  StateField,
  Transaction,
  type EditorState,
  type TransactionSpec,
} from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { isolateHistory } from "@codemirror/commands";
import {
  footnoteIdentifierKey as key,
  readMarkdownFootnotes,
} from "./footnote-editing.js";

interface ReturnPoint {
  readonly identifier: string;
  readonly from: number;
  readonly to: number;
  readonly cell: boolean;
}
const rememberReference = StateEffect.define<ReturnPoint>();
/** Table presentation resolves the current source cell after a return jump. */
export const restoreFootnoteCell = StateEffect.define<void>();
export const footnoteNavigationState = StateField.define<
  ReadonlyMap<string, ReturnPoint>
>({
  create: () => new Map(),
  update(value, transaction) {
    if (
      (!transaction.docChanged || value.size === 0) &&
      !transaction.effects.some((effect) => effect.is(rememberReference))
    )
      return value;
    const next = new Map(value);
    if (transaction.docChanged)
      for (const [id, point] of next)
        next.set(id, {
          ...point,
          from: transaction.changes.mapPos(point.from, 1),
          to: transaction.changes.mapPos(point.to, -1),
        });
    for (const effect of transaction.effects)
      if (effect.is(rememberReference))
        next.set(key(effect.value.identifier), effect.value);
    return next;
  },
});

export interface MarkdownFootnoteNavigation {
  readonly identifier: string;
  readonly direction: "definition" | "reference";
  readonly position: number;
  readonly transaction: TransactionSpec;
}

/** Pure selection navigation. Never adds source, document history or file targets. */
export function createMarkdownFootnoteNavigation(
  state: EditorState,
  at = state.selection.main.head,
  cell = false,
): MarkdownFootnoteNavigation | null {
  if (!Number.isInteger(at) || at < 0 || at > state.doc.length) return null;
  const index = readMarkdownFootnotes(state);
  if (!index) return null;
  const reference = index.references.find(
    (item) => at >= item.from && at <= item.to,
  );
  const definition = reference
    ? index.definitions.find(
        (item) => key(item.identifier) === key(reference.identifier),
      )
    : index.definitions.find((item) => at >= item.from && at <= item.to);
  if (!definition) return null;
  let position: number;
  let effects: StateEffect<unknown>[] = [];
  if (reference) {
    position = definition.from + definition.opening.length;
    effects = [rememberReference.of({ ...reference, cell })];
  } else {
    const remembered = state
      .field(footnoteNavigationState, false)
      ?.get(key(definition.identifier));
    const matching = index.references.filter(
      (item) => key(item.identifier) === key(definition.identifier),
    );
    const destination =
      matching.find(
        (item) => item.from === remembered?.from && item.to === remembered.to,
      ) ?? matching[0];
    if (!destination) return null;
    position = destination.to;
    if (
      destination.from === remembered?.from &&
      destination.to === remembered.to &&
      remembered.cell
    )
      effects.push(restoreFootnoteCell.of());
  }
  if (!state.field(footnoteNavigationState, false))
    effects.unshift(StateEffect.appendConfig.of(footnoteNavigationState));
  return {
    identifier: definition.identifier,
    direction: reference ? "definition" : "reference",
    position,
    transaction: {
      selection: EditorSelection.single(position),
      effects,
      annotations: [
        Transaction.addToHistory.of(false),
        isolateHistory.of("full"),
      ],
      scrollIntoView: true,
      userEvent: reference
        ? "select.footnote.definition"
        : "select.footnote.reference",
    },
  };
}

export function navigateMarkdownFootnote(
  view: EditorView,
  at = view.state.selection.main.head,
  cell = false,
  focus?: (view: EditorView) => boolean,
): boolean {
  if (view.composing) return false;
  const target = createMarkdownFootnoteNavigation(view.state, at, cell);
  if (!target) return false;
  view.dispatch(target.transaction);
  if (!focus?.(view)) view.focus();
  return true;
}
