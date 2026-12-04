import { ensureSyntaxTree } from "@codemirror/language";
import {
  EditorSelection,
  type EditorState,
  type SelectionRange,
  type TransactionSpec,
} from "@codemirror/state";
import { protectedMathRanges } from "./editing-context.js";

export type ContextSelection = "line" | "scope";
const scopes = new Set([
  "StrongEmphasis",
  "Emphasis",
  "Strikethrough",
  "Underline",
  "SuperscriptTag",
  "SubscriptTag",
  "Highlight",
  "InlineCode",
  "Link",
  "Image",
  "Autolink",
  "DollarMath",
  "FencedCode",
  "CodeBlock",
  "HTMLBlock",
  "Paragraph",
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
function directed(range: SelectionRange, from: number, to: number) {
  return range.anchor > range.head
    ? EditorSelection.range(to, from)
    : EditorSelection.range(from, to);
}

/** Select source boundaries, independent of wrapping and rendered DOM nodes. */
export function prepareContextSelection(
  state: EditorState,
  kind: ContextSelection,
): TransactionSpec | null {
  const tree =
    kind === "scope"
      ? ensureSyntaxTree(
          state,
          Math.max(...state.selection.ranges.map((r) => r.to)),
          25,
        )
      : null;
  if (kind === "scope" && !tree) return null;
  const ranges = state.selection.ranges.map((range) => {
    if (kind === "line") {
      const first = state.doc.lineAt(range.from);
      const last = state.doc.lineAt(range.empty ? range.to : range.to - 1);
      return directed(
        range,
        first.from,
        Math.min(state.doc.length, last.to + 1),
      );
    }
    const math = protectedMathRanges(state, range.from, range.to, tree!)
      .filter(
        (span) =>
          span.from <= range.from &&
          span.to >= range.to &&
          (!range.empty || (span.from <= range.head && range.head < span.to)),
      )
      .sort((a, b) => a.to - a.from - (b.to - b.from))[0];
    // The host parser can split a complete long formula into paragraphs.
    // Its canonical math range still owns both delimiters.
    if (math) return directed(range, math.from, math.to);
    let node = tree!.resolve(
      range.from,
      range.from === state.doc.length ? -1 : 1,
    );
    for (;;) {
      if (
        scopes.has(node.name) &&
        node.from <= range.from &&
        node.to >= range.to
      ) {
        return directed(range, node.from, node.to);
      }
      if (!node.parent) return range;
      node = node.parent;
    }
  });
  return {
    selection: EditorSelection.create(ranges, state.selection.mainIndex),
    scrollIntoView: true,
    userEvent: "select.context." + kind,
  };
}
