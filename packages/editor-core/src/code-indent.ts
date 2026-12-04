import { codeLanguageForInfo, codeLanguageId } from "@mdeditor/code-syntax";
import {
  ensureSyntaxTree,
  getIndentation,
  IndentContext,
  indentString,
  indentUnit,
  syntaxTree,
} from "@codemirror/language";
import { EditorState, type ChangeSpec } from "@codemirror/state";
import type { Tree } from "@lezer/common";
import {
  codeBlockAt,
  codeBlockNode,
  codeTextAtRange,
  type CodeBlockTarget,
} from "./code-copy.js";
import { readContainerSource } from "./container-source.js";
import { syntaxTreeAt } from "./syntax-context.js";
import { codeIndentWidthPreference } from "./code-indent-preference.js";

const supportedLanguages = new Set([
  "javascript",
  "typescript",
  "json",
  "jsonc",
  "css",
  "html",
  "python",
  "rust",
]);
const maximumBlockLength = 64 * 1024;
const literalNode = /String|Comment|CharacterLiteral|(?:^|Raw)Text$/u;

function readFence(state: EditorState, target: CodeBlockTarget | null) {
  if (!target?.fenced || target.to - target.from > maximumBlockLength)
    return null;
  const tree = syntaxTreeAt(state, target.to);
  const node = codeBlockNode(tree, target);
  if (!node) return null;
  const infoNode = node.getChild("CodeInfo");
  if (!infoNode) return null;
  const info = state.sliceDoc(infoNode.from, infoNode.to);
  const id = codeLanguageId(info);
  return id && supportedLanguages.has(id) ? { tree, node, info, id } : null;
}

export function canAutoIndentCode(
  state: EditorState,
  target: CodeBlockTarget | null,
): boolean {
  return !state.readOnly && readFence(state, target) !== null;
}

function protectedLine(tree: Tree, position: number): boolean {
  for (
    let node = tree.resolveInner(position, 1);
    node.parent;
    node = node.parent
  ) {
    if (
      node.from < position &&
      (!node.firstChild || literalNode.test(node.name))
    )
      return true;
  }
  return false;
}

function syntaxSignature(tree: Tree, source: string): string {
  const items: (string | null)[] = [];
  tree.iterate({
    enter(node) {
      items.push(node.name);
      if (!node.node.firstChild) items.push(source.slice(node.from, node.to));
    },
    leave() {
      items.push(null);
    },
  });
  return JSON.stringify(items);
}

type CodeIndentPlan =
  | {
      readonly status:
        "unsupported" | "unavailable" | "selection" | "unchanged";
    }
  | { readonly status: "ready"; readonly changes: readonly ChangeSpec[] };

/** Use the language's indentation rules on the code with Markdown prefixes removed. */
export function prepareCodeIndentation(
  state: EditorState,
  target?: CodeBlockTarget,
  scope: "block" | "selected-code" = "block",
): CodeIndentPlan {
  if (state.readOnly) return { status: "unavailable" };
  const selection = state.selection.main;
  if (
    scope === "selected-code" &&
    (selection.empty || state.selection.ranges.length !== 1)
  )
    return { status: "selection" };
  const block =
    target ??
    codeBlockAt(
      state,
      scope === "selected-code" ? selection.to - 1 : selection.head,
    );
  const fence = readFence(state, block);
  if (!block || !fence) return { status: "unsupported" };
  const { tree, node, info, id } = fence;
  const opening = state.doc.lineAt(node.from);
  const closing = node.getChildren("CodeMark")[1];
  if (
    scope === "selected-code" &&
    (selection.from <= opening.to ||
      selection.to > (closing ? state.doc.lineAt(closing.from).from : block.to))
  )
    return { status: "selection" };
  const selected = state.selection.ranges.filter(
    (range) => !range.empty && range.from < block.to && range.to > block.from,
  );
  if (selected.some((range) => range.from < block.from || range.to > block.to))
    return { status: "selection" };
  const projection = readContainerSource(state, tree, node.from, node.to, node);
  const padding = state.sliceDoc(
    projection.prefixes.get(opening.from) ?? opening.from,
    node.from,
  );
  if (!/^ {0,3}$/u.test(padding)) return { status: "unavailable" };
  const rawRows = projection.rows.slice(1, closing ? -1 : undefined);
  if (!rawRows.length) return { status: "unchanged" };
  const rows = rawRows.map((row) => {
    const removed = Math.min(padding.length, /^ */u.exec(row.text)![0].length);
    return {
      from: row.from + removed,
      text: row.text.slice(removed),
      missingPadding: padding.length - removed,
    };
  });
  const source = rows.map(({ text }) => text).join("\n");
  if (codeTextAtRange(state, block.from, block.to) !== source)
    return { status: "unavailable" };
  const configuredWidth = state.facet(codeIndentWidthPreference);
  const width = configuredWidth ?? (id === "python" || id === "rust" ? 4 : 2);
  const indentations = rows
    .map(({ text }) => /^[ \t]+(?=\S)/u.exec(text)?.[0])
    .filter(Boolean);
  const unit =
    configuredWidth === null &&
    id !== "python" &&
    indentations.length &&
    indentations.every((indent) => /^\t+$/u.test(indent!))
      ? "\t"
      : " ".repeat(width);
  const pendingCode = EditorState.create({
    doc: source,
    extensions: [
      codeLanguageForInfo(info)!,
      indentUnit.of(unit),
      EditorState.tabSize.of(state.tabSize),
    ],
  });
  const codeTree = ensureSyntaxTree(pendingCode, pendingCode.doc.length, 50);
  if (!codeTree) return { status: "unavailable" };
  // Indentation reads the tree published on the state rather than the parser context.
  const code =
    syntaxTree(pendingCode) === codeTree
      ? pendingCode
      : pendingCode.update({}).state;
  if (syntaxTree(code) !== codeTree) return { status: "unavailable" };
  const columns = new Map<number, number>();
  const context = new IndentContext(code, {
    overrideIndentation: (at) => columns.get(at) ?? -1,
  });
  const lines = selected.map((range) => ({
    first: state.doc.lineAt(range.from).number,
    last: state.doc.lineAt(range.to - 1).number,
  }));
  const edits: ChangeSpec[] = [];
  const updated = rows.map((row, index) => {
    const number = opening.number + index + 1;
    if (
      !/\S/u.test(row.text) ||
      (lines.length &&
        !lines.some(({ first, last }) => first <= number && number <= last))
    )
      return row.text;
    const line = code.doc.line(index + 1);
    if (protectedLine(codeTree, line.from)) return row.text;
    const indent = getIndentation(context, line.from);
    if (indent === null) return row.text;
    const before = /^[ \t]*/u.exec(row.text)![0];
    const after = indentString(code, indent);
    if (before === after) return row.text;
    columns.set(line.from, indent);
    edits.push({
      from: row.from,
      to: row.from + before.length,
      insert: " ".repeat(after ? row.missingPadding : 0) + after,
    });
    return after + row.text.slice(before.length);
  });
  if (!edits.length) return { status: "unchanged" };

  const formatted = updated.join("\n");
  const formattedCode = code.update({
    changes: { from: 0, to: code.doc.length, insert: formatted },
  }).state;
  const formattedTree = ensureSyntaxTree(
    formattedCode,
    formattedCode.doc.length,
    50,
  );
  if (
    !formattedTree ||
    syntaxSignature(codeTree, source) !==
      syntaxSignature(formattedTree, formatted)
  )
    return { status: "unavailable" };
  // Reparse the Markdown as well: a line moved left may become a closing fence.
  const changes = state.changes(edits);
  const candidate = state.update({ changes, filter: false }).state;
  const end = changes.mapPos(block.to, 1);
  if (codeTextAtRange(candidate, block.from, end) !== formatted)
    return { status: "unavailable" };
  return { status: "ready", changes: edits };
}
