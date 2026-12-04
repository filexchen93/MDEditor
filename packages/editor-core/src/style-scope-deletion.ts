import { isolateHistory } from "@codemirror/commands";
import { ensureSyntaxTree } from "@codemirror/language";
import { EditorSelection, type EditorState } from "@codemirror/state";
import { startsWithFootnoteReference } from "./footnote-markers.js";
import { markdownImageAtPosition } from "./image-editing.js";
import { inlineStyleBoundary } from "./inline-formatting.js";
import { markdownLinkAtPosition } from "./link-editing.js";
import { recordLiteralSelection } from "./selection-history.js";
import { typingStyleState } from "./typing-style.js";
import type { WordDeletionPlan } from "./word-editing.js";

const textStyles = new Set([
  "StrongEmphasis",
  "Emphasis",
  "Strikethrough",
  "Underline",
  "SuperscriptTag",
  "SubscriptTag",
  "Highlight",
]);
const inlineStyles = new Set([...textStyles, "InlineCode", "Autolink"]);

/** Remove the enclosing inline syntax with its delimiters in a single edit. */
export function prepareStyleScopeDeletion(
  state: EditorState,
): WordDeletionPlan {
  const typing = state.field(typingStyleState, false);
  if (
    state.readOnly ||
    typing?.composing ||
    typing?.ending ||
    !state.doc.length
  )
    return { status: "none" };
  const upto = Math.min(
    state.doc.length,
    state.selection.ranges.at(-1)!.to + 1,
  );
  const tree = ensureSyntaxTree(state, upto, 25);
  if (!tree) return { status: "pending" };

  let referencesReady: boolean | undefined;
  const canRemove = (node: typeof tree.topNode) => {
    if (node.name !== "Link" && node.name !== "Image")
      return inlineStyles.has(node.name);
    if (node.name === "Link" && startsWithFootnoteReference(state, node))
      return false;
    if (
      node.getChild("URL") ||
      node
        .getChildren("LinkMark")
        .some((mark) => state.sliceDoc(mark.from, mark.to) === "(")
    )
      return true;

    // The Markdown parser also emits reference candidates for literal
    // brackets. Wait until definitions elsewhere in the document are known.
    referencesReady ??= Boolean(ensureSyntaxTree(state, state.doc.length, 25));
    if (!referencesReady) return false;
    const target =
      node.name === "Image"
        ? markdownImageAtPosition(state, node.from + 2)
        : markdownLinkAtPosition(state, node.from + 1, true);
    return (
      target?.from === node.from &&
      target.to === node.to &&
      Boolean(target.source)
    );
  };
  const scopes = state.selection.ranges.map((range) => {
    let node = tree.resolve(range.from, 1);
    while (node.to < range.to || node.to === range.from || !canRemove(node)) {
      if (!node.parent) return null;
      node = node.parent;
    }
    // If the entire content of an outer style is deleted, remove its now
    // empty delimiters as well.
    for (let parent = node.parent; parent; parent = node.parent) {
      const open = parent.firstChild;
      const close = textStyles.has(parent.name)
        ? parent.lastChild
        : parent.name === "Link" || parent.name === "Image"
          ? node.nextSibling
          : null;
      if (
        open?.to !== node.from ||
        close?.from !== node.to ||
        ((parent.name === "Link" || parent.name === "Image") &&
          (state.sliceDoc(close.from, close.to) !== "]" || !canRemove(parent)))
      )
        break;
      node = parent;
    }
    return EditorSelection.range(node.from, node.to);
  });
  if (referencesReady === false) return { status: "pending" };
  const removals = scopes.filter((scope) => scope !== null);
  if (removals.length === 0) return { status: "none" };

  const merged: { from: number; to: number }[] = [];
  for (const { from, to } of EditorSelection.create(removals).ranges) {
    const previous = merged.at(-1);
    if (previous?.to === from) previous.to = to;
    else merged.push({ from, to });
  }
  const changes = state.changes(
    merged.map(({ from, to }) => {
      const before = state.sliceDoc(Math.max(0, from - 1), from);
      const after = state.sliceDoc(to, to + 1);
      return {
        from,
        to,
        // Keep adjacent delimiter runs independent after deleting between them.
        insert:
          before === after && /[*_~+`]/u.test(before)
            ? inlineStyleBoundary
            : "",
      };
    }),
  );
  return {
    status: "ready",
    semantic: false,
    transaction: {
      changes,
      selection: EditorSelection.create(
        state.selection.ranges.map((range, index) => {
          const scope = scopes[index];
          return scope
            ? EditorSelection.cursor(changes.mapPos(scope.from, -1))
            : range.map(changes);
        }),
        state.selection.mainIndex,
      ),
      effects: recordLiteralSelection.of(),
      annotations: isolateHistory.of("full"),
      userEvent: "delete.styleScope",
      scrollIntoView: true,
    },
  };
}
