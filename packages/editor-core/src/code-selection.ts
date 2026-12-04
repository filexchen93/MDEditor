import { ensureSyntaxTree } from "@codemirror/language";
import {
  EditorSelection,
  StateEffect,
  StateField,
  type EditorState,
  type TransactionSpec,
} from "@codemirror/state";
import { codeBlockAt, codeBlockNode, codeTextAtRange } from "./code-copy.js";
import type { CodeBlockTarget } from "./code-copy.js";
import { collectContainerLines } from "./container-presentation.js";
import { syntaxTreeAt } from "./syntax-context.js";

const selectBody = StateEffect.define<CodeBlockTarget>();

export const codeBodySelection = StateField.define<CodeBlockTarget | null>({
  create: () => null,
  update(block, transaction) {
    if (transaction.docChanged) return null;
    for (const effect of transaction.effects)
      if (effect.is(selectBody)) return effect.value;
    return transaction.newSelection.eq(transaction.startState.selection)
      ? block
      : null;
  },
});

export function selectedCodeText(
  state: EditorState,
  maximumLength: number,
): string | null {
  const block = state.field(codeBodySelection, false);
  const { from, to } = state.selection.main;
  return block && to - from <= maximumLength
    ? codeTextAtRange(state, block.from, block.to)
    : null;
}

type CodeSelectionScope =
  | { readonly kind: "keyboard" }
  | { readonly kind: "command"; readonly block?: CodeBlockTarget };

export function prepareCodeBodySelection(
  state: EditorState,
  scope: CodeSelectionScope,
): TransactionSpec | null {
  const current = state.selection.main;
  let block = scope.kind === "command" ? scope.block : undefined;
  if (!block) {
    if (
      !ensureSyntaxTree(
        state,
        Math.min(state.doc.length, state.doc.lineAt(current.head).to + 1),
        50,
      )
    )
      return null;
    block = codeBlockAt(state, current.head) ?? undefined;
    const partial = !block && codeBlockAt(state, current.head, "partial");
    if (partial && ensureSyntaxTree(state, state.doc.length, 50))
      block = codeBlockAt(state, current.head) ?? undefined;
  }
  if (!block) return null;

  const tree = syntaxTreeAt(state, block.to);
  const node = codeBlockNode(tree, block);
  if (!node) return null;
  let { from, to } = block;
  if (block.fenced) {
    const opening = state.doc.lineAt(from);
    if (opening.to >= to) return null;
    const first = state.doc.lineAt(opening.to + 1);
    const lastChild = node.lastChild;
    if (lastChild?.name === "CodeMark" && lastChild.from > from)
      to = state.doc.lineAt(lastChild.from).from - 1;
    if (to < first.from) return null;
    const lines = collectContainerLines(
      state,
      tree,
      opening.from,
      first.to,
      node,
    );
    const openingPrefix =
      lines.find((line) => line.from === opening.from)?.prefixTo ??
      opening.from;
    const firstPrefix =
      lines.find((line) => line.from === first.from)?.prefixTo ?? first.from;
    const padding = state.sliceDoc(openingPrefix, from);
    const available = /^ */u.exec(
      state.sliceDoc(firstPrefix, Math.min(first.to, firstPrefix + 3)),
    )![0].length;
    from =
      firstPrefix +
      (/^ {0,3}$/u.test(padding) ? Math.min(padding.length, available) : 0);
  }
  if (from >= to) return null;
  if (
    scope.kind === "keyboard" &&
    (state.selection.ranges.length !== 1 ||
      current.from < from ||
      current.to > to ||
      (current.from === from && current.to === to))
  )
    return null;
  const reversed = current.anchor > current.head;
  return {
    selection: EditorSelection.single(
      reversed ? to : from,
      reversed ? from : to,
    ),
    effects: selectBody.of(block),
    userEvent: "select.codeBody",
  };
}
