import { isolateHistory } from "@codemirror/commands";
import { ensureSyntaxTree } from "@codemirror/language";
import {
  EditorSelection,
  type EditorState,
  type SelectionRange,
  type TransactionSpec,
} from "@codemirror/state";
import { collectMarkdownExtensionRanges } from "@mdeditor/markdown";
import { lineContentStart } from "./container-prefix.js";
import {
  editingMarkdownProfile,
  protectedMathRanges,
} from "./editing-context.js";
import { footnoteMarkers } from "./footnote-markers.js";
import { recordLiteralSelection } from "./selection-history.js";
import { syntaxTreeAt } from "./syntax-context.js";
import { parseTableRow } from "./table.js";

type Tree = ReturnType<typeof syntaxTreeAt>;
const prose = /^(?:Paragraph|Task|ATXHeading[1-6]|SetextHeading[12])$/u;
const literalBlocks = new Set([
  "FrontMatter",
  "FencedCode",
  "CodeBlock",
  "HTMLBlock",
  "LinkReference",
  "HorizontalRule",
]);
const inlineAtoms = new Set([
  "InlineCode",
  "HTMLTag",
  "Link",
  "Autolink",
  "Image",
  "URL",
  "LinkTitle",
  "LinkLabel",
]);

interface InlineMathTarget {
  from: number;
  to: number;
  insert?: string;
}

function planTarget(
  state: EditorState,
  tree: Tree,
  range: SelectionRange,
): InlineMathTarget | null {
  const line = state.doc.lineAt(range.from);
  if (range.to > line.to || line.to > tree.length || line.length > 32768)
    return null;
  const raw = state.sliceDoc(range.from, range.to);
  const text = raw.trim();
  if (!range.empty && !text) return null;
  const from = range.from + (range.empty ? 0 : raw.indexOf(text));
  const to = from + text.length;
  let start = lineContentStart(state, line, tree);
  let end = line.to;
  let proseLine =
    /^[ \t]*$/u.test(line.text) &&
    from - line.from < 4 &&
    !line.text.slice(0, from - line.from).includes("\t");
  let blocked = false;
  let inlineBlocked = false;
  tree.iterate({
    from: Math.max(line.from, from - 1),
    to: Math.min(line.to, to + 1),
    enter(node) {
      if (node.from > to || node.to < from) return false;
      const interior = node.from < to && from < node.to;
      if (literalBlocks.has(node.name)) blocked = true;
      if (prose.test(node.name)) proseLine = true;
      if (
        node.name.startsWith("SetextHeading") &&
        line.from > node.from &&
        line.number === state.doc.lineAt(node.to).number
      )
        blocked = true;
      if (node.name.startsWith("ATXHeading")) {
        const mark = node.node.getChildren("HeaderMark").at(-1);
        if (
          mark &&
          ((mark.from >= start && to >= mark.from) ||
            (from === start && start === line.to && mark.to === line.to))
        )
          blocked = true;
      }
      if (
        (node.name === "ListItem" || node.name === "Blockquote") &&
        from === line.to &&
        start === line.to &&
        /[ \t]$/u.test(line.text)
      )
        proseLine = true;
      if (node.name === "Table") {
        if (line.number === state.doc.lineAt(node.from).number + 1) {
          blocked = true;
          return false;
        }
        const body = start;
        const cell = parseTableRow(state.sliceDoc(body, line.to)).find(
          (candidate) =>
            body + candidate.from <= from && to <= body + candidate.to,
        );
        if (!cell) blocked = true;
        else {
          start = body + cell.from;
          end = body + cell.to;
          proseLine = true;
        }
      }
      if (inlineAtoms.has(node.name) && interior) blocked = true;
      if (/(?:Mark|Marker)$/u.test(node.name) && interior) inlineBlocked = true;
      if (
        (node.name === "Escape" || node.name === "Entity") &&
        interior &&
        !(from <= node.from && node.to <= to)
      )
        inlineBlocked = true;
    },
  });
  if (blocked || !proseLine || from < start || to > end) return null;
  if (
    footnoteMarkers(state, from, to, tree).some(
      (marker) => marker.from < to && from < marker.to,
    )
  )
    return null;
  const profile = state.facet(editingMarkdownProfile);
  const source = state.sliceDoc(start, end);
  const existing = protectedMathRanges(state, from, to, tree).filter(
    (span) => span.from < to && from < span.to,
  );
  if (existing.length) {
    const prior = collectMarkdownExtensionRanges(source, profile).find(
      (math) =>
        math.kind === "inline-math" &&
        start + math.from <= from &&
        to <= start + math.to,
    );
    return existing.length === 1 &&
      prior &&
      existing[0]!.from === start + prior.from &&
      existing[0]!.to === start + prior.to
      ? { from: start + prior.from + 1, to: start + prior.to - 1 }
      : null;
  }
  if (inlineBlocked) return null;

  const insert = `$${text || "x"}$`;
  const offset = from - start;
  const endOffset = to - start;
  // Consecutive dollar delimiters can turn an adjacent inline formula into
  // literal text or a display-math delimiter.
  if (source[offset - 1] === "$" || source[endOffset] === "$") return null;
  const candidate = source.slice(0, offset) + insert + source.slice(endOffset);
  if (
    !collectMarkdownExtensionRanges(candidate, profile).some(
      (math) =>
        math.kind === "inline-math" &&
        math.from === offset &&
        math.to === offset + insert.length,
    )
  )
    return null;
  return { from, to, insert };
}

function planInlineMath(state: EditorState, tree: Tree) {
  if (
    state.readOnly ||
    !state.facet(editingMarkdownProfile).features.inlineMath
  )
    return null;
  const targets: InlineMathTarget[] = [];
  for (const range of state.selection.ranges) {
    const target = planTarget(state, tree, range);
    const previous = targets.at(-1);
    if (!target || (previous && previous.to >= target.from)) return null;
    targets.push(target);
  }
  return targets;
}

export function canFormatInlineMath(state: EditorState, tree: Tree): boolean {
  return planInlineMath(state, tree) !== null;
}

export function createInlineMathTransaction(
  state: EditorState,
): TransactionSpec | null {
  const end = state.selection.ranges.at(-1)!.to;
  const tree = ensureSyntaxTree(state, state.doc.lineAt(end).to, 50);
  const targets = tree ? planInlineMath(state, tree) : null;
  if (!targets) return null;
  const changes = state.changes(
    targets.flatMap(({ from, to, insert }) =>
      insert === undefined ? [] : [{ from, to, insert }],
    ),
  );
  return {
    changes,
    selection: EditorSelection.create(
      targets.map((target, index) => {
        const from =
          changes.mapPos(target.from, -1) +
          (target.insert === undefined ? 0 : 1);
        const to =
          target.insert === undefined
            ? changes.mapPos(target.to, 1)
            : from + target.insert.length - 2;
        const original = state.selection.ranges[index]!;
        return original.anchor > original.head
          ? EditorSelection.range(to, from)
          : EditorSelection.range(from, to);
      }),
      state.selection.mainIndex,
    ),
    effects: changes.empty ? undefined : recordLiteralSelection.of(),
    annotations: isolateHistory.of("full"),
    scrollIntoView: true,
    userEvent: "input.format.inlineMath",
  };
}
