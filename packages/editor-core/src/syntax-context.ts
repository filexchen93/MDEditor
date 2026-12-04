import {
  ensureSyntaxTree,
  syntaxTree,
  syntaxTreeAvailable,
} from "@codemirror/language";
import type { EditorState } from "@codemirror/state";

/** Reuse completed parser work before it is published by another transaction.
 * Eligibility and toolbar reads must not spend a new parsing budget. */
export function syntaxTreeAt(state: EditorState, upto: number) {
  const published = syntaxTree(state);
  return syntaxTreeAvailable(state, upto)
    ? (ensureSyntaxTree(state, upto, 0) ?? published)
    : published;
}
