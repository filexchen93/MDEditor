import { isolateHistory } from "@codemirror/commands";
import { ensureSyntaxTree } from "@codemirror/language";
import {
  EditorSelection,
  Text,
  type EditorState,
  type TransactionSpec,
} from "@codemirror/state";
import { clipboardTableMarkdown, parseDelimitedTable } from "./clipboard.js";
import { containerBreakText, lineContentStart } from "./container-prefix.js";
import { readContainerSource } from "./container-source.js";
import {
  editingMarkdownProfile,
  protectedMathRanges,
} from "./editing-context.js";
import { recordLiteralSelection } from "./selection-history.js";
import { parseTableRow } from "./table.js";

type Tree = NonNullable<ReturnType<typeof ensureSyntaxTree>>;
type Node = Tree["topNode"];
const selectionCharacterLimit = 128 * 1024;
const blankContainerLine = /^[\t >]*$/u;

function paragraphAt(tree: Tree, at: number, bias: -1 | 1): Node | null {
  for (let node: Node | null = tree.resolve(at, bias); node; node = node.parent)
    if (node.name === "Paragraph") return node;
  return null;
}

function selectionTarget(state: EditorState, tree: Tree) {
  const range = state.selection.main;
  if (
    state.readOnly ||
    !state.facet(editingMarkdownProfile).features.gfmTable ||
    state.selection.ranges.length !== 1 ||
    range.empty ||
    range.to - range.from > selectionCharacterLimit
  )
    return null;
  const firstLine = state.doc.lineAt(range.from);
  const lastLine = state.doc.lineAt(range.to - 1);
  if (
    lastLine.number <= firstLine.number ||
    lastLine.number - firstLine.number >= 512 ||
    range.to < lastLine.to ||
    tree.length < lastLine.to
  )
    return null;
  const bodyStart = lineContentStart(state, firstLine, tree);
  if (range.from !== firstLine.from && range.from !== bodyStart) return null;
  const first = paragraphAt(tree, bodyStart, 1);
  const last = paragraphAt(tree, lastLine.to, -1);
  const owner = first?.parent;
  if (
    !first ||
    !last ||
    !owner ||
    !last.parent ||
    !["Document", "Blockquote", "ListItem"].includes(owner.name) ||
    owner.name !== last.parent.name ||
    owner.from !== last.parent.from ||
    owner.to !== last.parent.to
  )
    return null;
  for (
    let node: Node | null = first;
    node && node.from <= last.from;
    node = node.nextSibling
  )
    if (node.name !== "Paragraph" && node.name !== "QuoteMark") return null;
  const from = firstLine.from;
  const to = lastLine.to;
  const projected =
    owner.name === "Document"
      ? null
      : readContainerSource(state, tree, from, to, owner);
  const text = projected?.source ?? state.doc.sliceString(from, to);
  if (/^\s*\[\^[^\]\s]+\]:/mu.test(text)) return null;
  const rows =
    parseDelimitedTable(text, "\t") ?? parseDelimitedTable(text, ",");
  if (!rows) return null;
  if (
    protectedMathRanges(state, from, to, tree).some(
      (span) =>
        span.from < to &&
        from < span.to &&
        state.doc.sliceString(span.from, span.from + 2) === "$$",
    )
  )
    return null;
  const prefix = projected
    ? state.doc.sliceString(from, projected.rows[0]!.from)
    : "";
  const continuation = projected
    ? (containerBreakText(state, first, "line")?.slice(1) ?? prefix)
    : "";
  // A subset of a prose paragraph needs a blank line before the new table.
  const before = first.from < from ? `${continuation.trimEnd()}\n` : "";
  const nextItem = owner.name === "ListItem" ? owner.nextSibling : null;
  // Adjacent list items already end the table. A blank line would loosen the list.
  const after =
    lastLine.number < state.doc.lines &&
    !blankContainerLine.test(state.doc.line(lastLine.number + 1).text) &&
    !(nextItem?.name === "ListItem" && nextItem.from === to + 1)
      ? `\n${continuation.trimEnd()}`
      : "";
  return { from, to, rows, prefix, continuation, before, after };
}

export function canConvertSelectionToTable(
  state: EditorState,
  tree: Tree,
): boolean {
  return selectionTarget(state, tree) !== null;
}

export function createTableFromTextTransaction(
  state: EditorState,
): TransactionSpec | null {
  const end = state.selection.main.to;
  const tree = ensureSyntaxTree(state, Math.min(state.doc.length, end + 1), 50);
  const target = tree && selectionTarget(state, tree);
  if (!target) return null;
  const { from, to, rows, prefix, continuation, before, after } = target;
  const lines = clipboardTableMarkdown(rows, true).split("\n");
  const table = lines
    .map((line, index) => (index ? continuation : prefix) + line)
    .join("\n");
  const tableFrom = from + before.length + prefix.length;
  const tableTo = from + before.length + table.length;
  const dataStart =
    from +
    before.length +
    prefix.length +
    lines[0]!.length +
    1 +
    continuation.length +
    lines[1]!.length +
    1 +
    continuation.length;
  const transaction: TransactionSpec = {
    changes: {
      from,
      to,
      insert: Text.of(`${before}${table}${after}`.split("\n")),
    },
    selection: EditorSelection.cursor(
      dataStart + (parseTableRow(lines[2]!)[0]?.from ?? 0),
    ),
    effects: recordLiteralSelection.of(),
    annotations: isolateHistory.of("full"),
    scrollIntoView: true,
    userEvent: "input.table.fromText",
  };
  // Verify the exact table span. GFM can absorb following prose as short rows.
  const next = state.update({ ...transaction, filter: false }).state;
  const parsed = ensureSyntaxTree(
    next,
    Math.min(next.doc.length, tableTo + 1),
    50,
  );
  let owner = parsed?.resolve(tableFrom + 1, 1);
  while (owner?.parent && owner.name !== "Table") owner = owner.parent;
  return owner?.name === "Table" &&
    owner.from === tableFrom &&
    owner.to === tableTo
    ? transaction
    : null;
}
