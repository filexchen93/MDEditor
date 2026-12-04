import { isolateHistory } from "@codemirror/commands";
import { ensureSyntaxTree } from "@codemirror/language";
import {
  Text,
  type EditorSelection,
  type EditorState,
  type TransactionSpec,
} from "@codemirror/state";
import type { Tree } from "@lezer/common";
import { collectMarkdownExtensionRanges } from "@mdeditor/markdown";
import { replaceBlockBody } from "./block-body-edit.js";
import { codeTextAtRange } from "./code-copy.js";
import { containerBreakText } from "./container-prefix.js";
import { readContainerSource } from "./container-source.js";
import {
  editingMarkdownProfile,
  protectedMathRanges,
} from "./editing-context.js";
import { mathBlockAtSelection } from "./math-block-editing.js";
import { recordLiteralSelection } from "./selection-history.js";

export interface FormulaSource {
  readonly source: string;
  readonly displayMode: boolean;
}
export type FormulaEditTarget = FormulaSource;

interface Formula {
  readonly kind: "inline" | "single" | "dollar" | "fenced";
  readonly source: string;
  readonly opening: number;
  readonly closing: number;
  readonly bodyFrom: number;
  readonly bodyTo: number;
  readonly continuation: string;
}

const snapshots = new WeakMap<
  FormulaEditTarget,
  { formula: Formula; doc: Text; selection: EditorSelection }
>();

function inlineFormula(state: EditorState, tree: Tree): Formula | null {
  const { from, to } = state.selection.main;
  const line = state.doc.lineAt(from);
  const profile = state.facet(editingMarkdownProfile);
  if (
    !profile.features.inlineMath ||
    to > line.to ||
    line.to > tree.length ||
    !line.text.includes("$")
  )
    return null;
  const span = protectedMathRanges(state, from, to, tree).find(
    (range) =>
      range.from <= from &&
      to <= range.to &&
      line.from <= range.from &&
      range.to <= line.to &&
      state.sliceDoc(range.from, range.from + 1) === "$" &&
      state.sliceDoc(range.from + 1, range.from + 2) !== "$",
  );
  if (!span) return null;
  const raw = state.doc.sliceString(span.from, span.to);
  const match = collectMarkdownExtensionRanges(raw, profile).find(
    (range) =>
      range.kind === "inline-math" &&
      range.from === 0 &&
      range.to === raw.length,
  );
  if (!match) return null;
  const opening = span.from;
  const closing = span.to - 1;
  return {
    kind: "inline",
    source: match.content ?? "",
    opening,
    closing,
    bodyFrom: opening + 1,
    bodyTo: closing,
    continuation: "",
  };
}

function blockFormula(
  state: EditorState,
  tree: Tree,
  span: NonNullable<ReturnType<typeof mathBlockAtSelection>>,
): Formula | null {
  let node = tree.resolve(Math.min(span.from + 1, span.to), 1);
  while (
    node.parent &&
    !["FencedCode", "Paragraph", "Task"].includes(node.name)
  )
    node = node.parent;
  if (node.name === "FencedCode" && node.from === span.from) {
    const [opening, closing] = node.getChildren("CodeMark");
    const source = codeTextAtRange(state, span.from, span.to);
    if (!opening || !closing || source === null) return null;
    const line = state.doc.lineAt(opening.from);
    return {
      kind: "fenced",
      source,
      opening: opening.from,
      closing: closing.from,
      bodyFrom: state.doc.line(line.number + 1).from,
      bodyTo: state.doc.lineAt(closing.from).from,
      continuation:
        containerBreakText(state, node, "line")?.slice(1) ??
        state.doc.sliceString(line.from, opening.from),
    };
  }
  const line = state.doc.lineAt(span.from);
  const offset = state.doc.sliceString(span.from, line.to).indexOf("$$");
  if (offset < 0) return null;
  const opening = span.from + offset;
  const projected = readContainerSource(state, tree, opening, span.to);
  const profile = state.facet(editingMarkdownProfile);
  const match = collectMarkdownExtensionRanges(projected.source, profile).find(
    (range) =>
      range.kind === "block-math" &&
      range.from === 0 &&
      range.to === projected.source.length,
  );
  if (!match) return null;
  const source = match.content ?? "";
  const closing = projected.position(projected.source.lastIndexOf("$$"));
  const closingLine = state.doc.lineAt(closing);
  if (line.number === closingLine.number) {
    const from = opening + projected.source.indexOf(source, 2);
    return {
      kind: "single",
      source,
      opening,
      closing,
      bodyFrom: from,
      bodyTo: from + source.length,
      continuation: containerBreakText(state, node, "line")?.slice(1) ?? "",
    };
  }
  return {
    kind: "dollar",
    source,
    opening,
    closing,
    bodyFrom: state.doc.line(line.number + 1).from,
    bodyTo: closingLine.from,
    continuation: state.doc.sliceString(
      closingLine.from,
      projected.prefixes.get(closingLine.from) ?? closingLine.from,
    ),
  };
}

function formulaAtSelection(state: EditorState, tree: Tree): Formula | null {
  if (state.selection.ranges.length !== 1) return null;
  const block = mathBlockAtSelection(state, tree);
  return block ? blockFormula(state, tree, block) : inlineFormula(state, tree);
}

export function canReadFormula(
  state: EditorState,
  tree: Tree,
  inMathBlock: boolean,
): boolean {
  return (
    state.selection.ranges.length === 1 &&
    (inMathBlock || inlineFormula(state, tree) !== null)
  );
}

function readFormula(state: EditorState) {
  const end = state.doc.lineAt(state.selection.main.to).to;
  const tree = ensureSyntaxTree(state, Math.min(state.doc.length, end + 1), 50);
  return tree ? formulaAtSelection(state, tree) : null;
}

function formulaSource(formula: Formula): FormulaSource {
  return { source: formula.source, displayMode: formula.kind !== "inline" };
}

export function readFormulaSource(state: EditorState): FormulaSource | null {
  const formula = readFormula(state);
  return formula && formulaSource(formula);
}

export function prepareFormulaEdit(
  state: EditorState,
): FormulaEditTarget | null {
  if (state.readOnly) return null;
  const formula = readFormula(state);
  if (!formula) return null;
  const target = Object.freeze(formulaSource(formula));
  snapshots.set(target, {
    doc: state.doc,
    selection: state.selection,
    formula,
  });
  return target;
}

export function createFormulaEdit(
  state: EditorState,
  target: FormulaEditTarget,
  value: string,
): TransactionSpec | null {
  const snapshot = snapshots.get(target);
  if (state.readOnly || !snapshot?.doc.eq(state.doc)) return null;
  const source = value.replace(/\r\n?/gu, "\n");
  const { formula, selection } = snapshot;
  const { kind, opening, closing, bodyFrom, bodyTo, continuation } = formula;
  if (source === target.source) return { selection };
  const multiline = source.includes("\n");
  if (kind === "inline" && (multiline || !source.trim())) return null;

  const changes =
    kind === "fenced" || kind === "dollar"
      ? replaceBlockBody(
          state,
          opening,
          closing,
          continuation,
          target.source,
          source,
        )
      : kind === "single" && multiline
        ? state.changes({
            from: opening + 2,
            to: closing,
            insert: Text.of([
              "",
              ...source.split("\n").map((line) => continuation + line),
              continuation,
            ]),
          })
        : state.changes({ from: bodyFrom, to: bodyTo, insert: source });
  const expectedClosing = changes.mapPos(closing, 1);
  const draft = state.update({
    changes,
    selection: { anchor: opening + 1 },
    filter: false,
  }).state;
  const tree = ensureSyntaxTree(
    draft,
    Math.min(draft.doc.length, draft.doc.lineAt(expectedClosing).to + 1),
    50,
  );
  const verified = tree ? formulaAtSelection(draft, tree) : null;
  if (
    !verified ||
    verified.opening !== opening ||
    verified.closing !== expectedClosing ||
    (verified.kind !== "inline") !== target.displayMode ||
    verified.source !== source
  )
    return null;
  return {
    changes,
    selection: selection.map(changes),
    effects: recordLiteralSelection.of(),
    annotations: isolateHistory.of("full"),
    scrollIntoView: true,
    userEvent: "input.formula.edit",
  };
}
