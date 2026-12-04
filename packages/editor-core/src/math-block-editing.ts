import { isolateHistory } from "@codemirror/commands";
import { ensureSyntaxTree } from "@codemirror/language";
import {
  EditorSelection,
  Text,
  type EditorState,
  type TransactionSpec,
} from "@codemirror/state";
import type { SyntaxNode, Tree } from "@lezer/common";
import { createBlockBoundaryNavigation } from "./block-editing.js";
import { containerBreakText, lineContentStart } from "./container-prefix.js";
import {
  editingMarkdownProfile,
  protectedMathRanges,
} from "./editing-context.js";
import { syntaxTreeAt } from "./syntax-context.js";

function enclosingBlock(node: SyntaxNode): SyntaxNode {
  while (
    node.parent &&
    !["FencedCode", "CodeBlock", "Paragraph", "Task"].includes(node.name)
  )
    node = node.parent;
  return node;
}

/** Complete a typed opener using the paragraph's existing container. */
export function prepareTypedMathBlockEnter(
  state: EditorState,
): TransactionSpec | null {
  const { main, ranges } = state.selection;
  if (state.readOnly || !main.empty || ranges.length !== 1) return null;
  const row = state.doc.lineAt(main.head);
  if (
    main.head !== row.to ||
    row.length > 4096 ||
    !/\$\$[ \t]*$/u.test(row.text)
  )
    return null;
  if (!state.facet(editingMarkdownProfile).features.blockMath) return null;
  const tree = ensureSyntaxTree(
    state,
    Math.min(state.doc.length, row.to + 1),
    30,
  );
  if (!tree) return null;
  const node = enclosingBlock(tree.resolve(main.head, -1));
  if (!["Paragraph", "Task"].includes(node.name) || node.from < row.from)
    return null;
  const opener = lineContentStart(state, row, tree);
  if (!/^\$\$[ \t]*$/u.test(state.sliceDoc(opener, row.to))) return null;
  if (
    protectedMathRanges(state, opener, opener + 2, tree, "block").some(
      (span) =>
        span.from <= opener &&
        span.to >= opener + 2 &&
        (span.from < row.from || span.to > row.to),
    )
  )
    return null;
  const prefix =
    containerBreakText(state, node, "line")?.slice(1) ??
    state.sliceDoc(row.from, opener);
  const insert = Text.of(["", prefix, `${prefix}$$`]);
  return {
    changes: { from: row.to, insert },
    selection: EditorSelection.cursor(row.to + 1 + prefix.length),
    scrollIntoView: true,
    annotations: isolateHistory.of("full"),
    userEvent: "input.math-block-start",
  };
}

/** Locate a closed display formula using the same grammar as the editor. */
export function mathBlockAtSelection(
  state: EditorState,
  tree: Tree,
): { from: number; to: number; projected?: true } | null {
  const { main, ranges } = state.selection;
  if (
    ranges.length !== 1 ||
    !state.facet(editingMarkdownProfile).features.blockMath
  )
    return null;
  const at = main.empty ? main.head : main.from + 1;
  const right = enclosingBlock(tree.resolve(at, 1));
  const node =
    right.name === "Document" ? enclosingBlock(tree.resolve(at, -1)) : right;
  if (main.from >= node.from && main.to <= node.to) {
    if (
      (node.name === "Paragraph" || node.name === "Task") &&
      node.getChild("MathMark")
    )
      return node;
    if (node.name === "FencedCode") {
      const info = node.getChild("CodeInfo");
      if (
        info &&
        /^(?:math|katex|latex)$/iu.test(
          state.sliceDoc(info.from, info.to).trim(),
        ) &&
        node.lastChild?.name === "CodeMark" &&
        node.lastChild.from > info.to
      )
        return node;
      return null;
    }
  }
  const span = protectedMathRanges(
    state,
    main.from,
    main.to,
    tree,
    "block",
  ).find((span) => span.from <= main.from && span.to >= main.to);
  return span ? { ...span, projected: true } : null;
}

export function prepareFinishMathBlock(
  state: EditorState,
): TransactionSpec | null {
  if (state.readOnly) return null;
  let tree = syntaxTreeAt(state, state.selection.main.to);
  let target = mathBlockAtSelection(state, tree);
  if (!target && tree.length < state.doc.length) {
    tree = ensureSyntaxTree(state, state.doc.length, 30) ?? tree;
    target = mathBlockAtSelection(state, tree);
  }
  if (!target) return null;
  const closingLine = state.doc.lineAt(target.to);
  if (target.projected && closingLine.number < state.doc.lines) {
    const next = state.doc.line(closingLine.number + 1);
    const parsed = ensureSyntaxTree(state, next.to, 30) ?? tree;
    const anchor = lineContentStart(state, next, parsed);
    // Beyond the parser's eager math lookahead, ordinary Markdown may group
    // the following line with the closing delimiter. Keep that prose reachable.
    if (anchor < next.to && /\S/u.test(state.sliceDoc(anchor, next.to)))
      return {
        selection: EditorSelection.cursor(anchor),
        scrollIntoView: true,
        userEvent: "select.block-boundary",
      };
  }
  return (
    createBlockBoundaryNavigation(state, target.from, target.to, 1) ??
    createBlockBoundaryNavigation(state, closingLine.from, target.to, 1)
  );
}
