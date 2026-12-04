import { isolateHistory } from "@codemirror/commands";
import { ensureSyntaxTree } from "@codemirror/language";
import {
  type Text,
  type EditorSelection,
  type EditorState,
  type TransactionSpec,
} from "@codemirror/state";
import type { SyntaxNode, Tree } from "@lezer/common";
import { codeTextAtRange } from "./code-copy.js";
import { replaceBlockBody } from "./block-body-edit.js";
import { containerBreakText } from "./container-prefix.js";
import { editingMarkdownProfile } from "./editing-context.js";
import { recordLiteralSelection } from "./selection-history.js";

export interface DiagramEditTarget {
  readonly source: string;
}

interface Snapshot {
  readonly document: Text;
  readonly selection: EditorSelection;
  readonly block: SyntaxNode;
  readonly opening: SyntaxNode;
  readonly closing: SyntaxNode;
  readonly continuation: string;
}

const snapshots = new WeakMap<DiagramEditTarget, Snapshot>();

function mermaidFence(
  state: EditorState,
  tree: Tree,
  at: number,
  side: -1 | 1,
) {
  let block = tree.resolve(at, side);
  while (block.parent && block.name !== "FencedCode") block = block.parent;
  if (block.name !== "FencedCode") return null;
  const info = block.getChild("CodeInfo");
  if (
    !info ||
    state.sliceDoc(info.from, info.to).trim().toLowerCase() !== "mermaid"
  )
    return null;
  const [opening, closing] = block.getChildren("CodeMark");
  return opening && closing ? { block, opening, closing } : null;
}

function selectedDiagram(state: EditorState, tree: Tree) {
  if (
    state.selection.ranges.length !== 1 ||
    !state.facet(editingMarkdownProfile).features.mermaid
  )
    return null;
  const { main } = state.selection;
  const at = main.empty ? main.head : main.from + 1;
  const diagram =
    mermaidFence(state, tree, at, 1) ?? mermaidFence(state, tree, at, -1);
  return diagram &&
    main.from >= diagram.block.from &&
    main.to <= diagram.block.to
    ? diagram
    : null;
}

export function canReadDiagram(state: EditorState, tree: Tree): boolean {
  return selectedDiagram(state, tree) !== null;
}

function readSelectedDiagram(state: EditorState) {
  const tree = ensureSyntaxTree(
    state,
    Math.min(state.doc.length, state.selection.main.to + 1),
    50,
  );
  return tree ? selectedDiagram(state, tree) : null;
}

export function readDiagramSource(state: EditorState): string | null {
  const diagram = readSelectedDiagram(state);
  return diagram
    ? codeTextAtRange(state, diagram.block.from, diagram.block.to)
    : null;
}

export function prepareDiagramEdit(
  state: EditorState,
): DiagramEditTarget | null {
  if (state.readOnly) return null;
  const diagram = readSelectedDiagram(state);
  if (!diagram) return null;
  const { block, opening } = diagram;
  const source = codeTextAtRange(state, block.from, block.to);
  if (source === null) return null;
  const first = state.doc.lineAt(opening.from);
  const continuation =
    containerBreakText(state, block, "line")?.slice(1) ??
    state.sliceDoc(first.from, opening.from);
  const target = Object.freeze({ source });
  snapshots.set(target, {
    ...diagram,
    continuation,
    document: state.doc,
    selection: state.selection,
  });
  return target;
}

/** Rewrite changed physical body lines, then verify the same fence still owns them. */
export function createDiagramEdit(
  state: EditorState,
  target: DiagramEditTarget,
  value: string,
): TransactionSpec | null {
  const snapshot = snapshots.get(target);
  if (
    state.readOnly ||
    !snapshot?.document.eq(state.doc) ||
    !state.facet(editingMarkdownProfile).features.mermaid
  )
    return null;
  const source = value.replace(/\r\n?/gu, "\n");
  if (source === target.source) return { selection: snapshot.selection };
  const { block, opening, closing, continuation } = snapshot;
  const changes = replaceBlockBody(
    state,
    opening.from,
    closing.from,
    continuation,
    target.source,
    source,
  );
  const draft = state.update({ changes, filter: false }).state;
  const nextEnd = changes.mapPos(block.to, 1);
  const tree = ensureSyntaxTree(
    draft,
    Math.min(draft.doc.length, nextEnd + 1),
    50,
  );
  const verified = tree ? mermaidFence(draft, tree, block.from, 1) : null;
  if (
    !verified ||
    verified.block.to !== nextEnd ||
    verified.closing.from !== changes.mapPos(closing.from, 1) ||
    codeTextAtRange(draft, block.from, nextEnd) !== source
  )
    return null;
  return {
    changes,
    selection: snapshot.selection.map(changes),
    effects: recordLiteralSelection.of(),
    annotations: isolateHistory.of("full"),
    scrollIntoView: true,
    userEvent: "input.diagram.edit",
  };
}
