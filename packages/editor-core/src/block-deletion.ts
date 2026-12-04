import { isolateHistory } from "@codemirror/commands";
import { ensureSyntaxTree } from "@codemirror/language";
import { EditorSelection, type EditorState } from "@codemirror/state";
import { protectedMathRanges } from "./editing-context.js";
import { typingStyleState } from "./typing-style.js";
import type { WordDeletionPlan } from "./word-editing.js";
import { getBlockBoundaryNeighbour } from "./block-editing.js";
import { lineContentStart } from "./container-prefix.js";

const blocks = new Set([
  "Paragraph",
  "Task",
  "FencedCode",
  "CodeBlock",
  "Table",
  "HTMLBlock",
  "FrontMatter",
  "LinkReference",
  "HorizontalRule",
  "ATXHeading1",
  "ATXHeading2",
  "ATXHeading3",
  "ATXHeading4",
  "ATXHeading5",
  "ATXHeading6",
  "SetextHeading1",
  "SetextHeading2",
]);

/** Remove complete source blocks; preview text never supplies edit boundaries. */
export function prepareCurrentBlockDeletion(
  state: EditorState,
): WordDeletionPlan {
  if (
    state.readOnly ||
    state.field(typingStyleState, false)?.composing ||
    state.field(typingStyleState, false)?.ending
  )
    return { status: "none" };
  if (!state.doc.length) return { status: "none" };
  const tree = ensureSyntaxTree(state, state.doc.length, 25);
  if (!tree) return { status: "pending" };
  const owner = (position: number) => {
    const line = state.doc.lineAt(position);
    const find = (side: -1 | 1) => {
      let node = tree.resolve(position, side);
      while (node.parent && !blocks.has(node.name)) node = node.parent;
      if (
        !blocks.has(node.name) ||
        node.from > position ||
        node.to < position ||
        state.doc.lineAt(node.to).number < line.number
      )
        return null;
      // The marker-bearing first paragraph owns the entire list item,
      // including its nested children. Later paragraphs remain separate blocks.
      if (node.name === "Paragraph" || node.name === "Task") {
        let item = node.parent;
        if (item?.name === "Task") item = item.parent;
        if (
          item?.name === "ListItem" &&
          state.doc.lineAt(item.from).number ===
            state.doc.lineAt(node.from).number
        )
          node = item;
      }
      return { from: node.from, to: node.to };
    };
    let span = find(1) ?? find(-1) ?? { from: line.from, to: line.to };
    for (const math of protectedMathRanges(state, position, position, tree)) {
      if (
        state.sliceDoc(math.from, math.from + 2) === "$$" &&
        math.from <= span.from &&
        math.to >= span.to
      )
        span = { from: math.from, to: math.to };
    }
    return span;
  };
  const requested = state.selection.ranges.map((range) => {
    const first = owner(range.from),
      last = owner(range.empty ? range.to : range.to - 1);
    const firstLine = state.doc.lineAt(first.from),
      lastLine = state.doc.lineAt(Math.max(first.from, last.to - 1));
    let from = firstLine.from,
      to = Math.min(state.doc.length, lastLine.to + 1);
    const quote = /^(?:[ \t]*>[ \t]*)*/u
      .exec(firstLine.text)![0]
      .replace(/[ \t]/gu, "");
    const separator = (text: string) => text.replace(/[ \t]/gu, "") === quote;
    // Consume one separator belonging to the removed block, without joining
    // its neighbors or collecting an adjacent empty list item.
    if (!separator(firstLine.text)) {
      if (to < state.doc.length) {
        const next = state.doc.lineAt(to);
        if (separator(next.text)) to = Math.min(state.doc.length, next.to + 1);
      } else if (firstLine.number > 1) {
        const previous = state.doc.line(firstLine.number - 1);
        if (separator(previous.text)) from = previous.from;
      }
    }
    return { from, to, last };
  });
  type Removal = (typeof requested)[number];
  const merged: Removal[] = [];
  const groups = new Map<Removal, Removal>();
  for (const span of [...requested].sort((a, b) => a.from - b.from)) {
    const previous = merged.at(-1);
    if (previous && previous.to >= span.from) {
      if (span.to > previous.to) {
        previous.to = span.to;
        previous.last = span.last;
      }
      groups.set(span, previous);
    } else {
      const removal = { ...span };
      merged.push(removal);
      groups.set(span, removal);
    }
  }
  if (merged.every((span) => span.from === span.to)) return { status: "none" };
  const changes = state.changes(
    merged.map(({ from, to }) => ({ from, to, insert: "" })),
  );
  const carets = new Map(
    merged.map((span) => {
      // Resolve the last parsed block inside the deletion. A canonical long
      // formula can span several parser paragraphs, so its first node is unsafe.
      let tail = tree.resolve(Math.max(span.last.from, span.last.to - 1), -1);
      while (tail.parent && !blocks.has(tail.name)) tail = tail.parent;
      const next = blocks.has(tail.name)
        ? getBlockBoundaryNeighbour(state, tail.from, tail.to, 1)
        : null;
      const anchor =
        next && next.anchor >= span.to
          ? next.anchor
          : span.to < state.doc.length
            ? lineContentStart(state, state.doc.lineAt(span.to), tree)
            : span.to;
      return [span, changes.mapPos(anchor, -1)] as const;
    }),
  );
  return {
    status: "ready",
    semantic: false,
    transaction: {
      changes,
      selection: EditorSelection.create(
        requested.map((span) =>
          EditorSelection.cursor(carets.get(groups.get(span)!)!),
        ),
        state.selection.mainIndex,
      ),
      annotations: isolateHistory.of("full"),
      userEvent: "delete.block",
      scrollIntoView: true,
    },
  };
}
