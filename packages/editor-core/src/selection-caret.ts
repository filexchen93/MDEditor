import { ensureSyntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import { markdownLinkAtPosition } from "./link-editing.js";

export type SelectionCaret = boolean | "input";

/** Input stays at the deletion boundary unless a retained label or code body owns it. */
export function selectionUsesBoundary(
  state: EditorState,
  at: number,
  placement: SelectionCaret,
): boolean {
  if (placement !== "input") return placement;
  const tree = ensureSyntaxTree(state, Math.min(state.doc.length, at + 1), 50);
  for (
    let node = tree?.resolve(at, -1);
    node;
    node = node.parent ?? undefined
  ) {
    if (node.name === "InlineCode" && at === node.to) return true;
    if (
      node.name === "InlineCode" &&
      node.firstChild &&
      node.lastChild &&
      at > node.firstChild.to &&
      at <= node.lastChild.from
    )
      return false;
  }
  const target = markdownLinkAtPosition(state, at);
  if (!target) return true;
  const labelFrom = target.from + 1;
  const labelTo = labelFrom + target.rawLabel.length;
  if (at < labelFrom || at > labelTo) return true;
  let first = labelFrom;
  tree?.iterate({
    from: labelFrom,
    to: at,
    enter(node) {
      if (node.name.endsWith("Mark") && node.from <= first && node.to > first)
        first = node.to;
    },
  });
  return at <= first;
}
