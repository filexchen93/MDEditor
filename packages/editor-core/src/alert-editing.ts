import { isolateHistory } from "@codemirror/commands";
import { ensureSyntaxTree } from "@codemirror/language";
import {
  EditorSelection,
  Text,
  type ChangeSpec,
  type EditorState,
  type TransactionSpec,
} from "@codemirror/state";
import type { SyntaxNode, Tree } from "@lezer/common";
import type { MarkdownAlertKind } from "@mdeditor/markdown";
import { editingMarkdownProfile } from "./editing-context.js";
import { insertStandaloneBlock } from "./standalone-block.js";

const alertKinds = new Set(["note", "tip", "important", "warning", "caution"]);
const alertHeader =
  /^( {0,3}>[ \t]*\[!)(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*$/iu;

type AlertMarker = {
  readonly operation: "edit";
  readonly current: MarkdownAlertKind;
  readonly from: number;
  readonly to: number;
};
export type MarkdownAlertTarget =
  | AlertMarker
  | {
      readonly operation: "insert";
      readonly current: null;
      readonly at: number;
    }
  | {
      readonly operation: "wrap";
      readonly current: null;
      readonly from: number;
      readonly to: number;
      readonly quoted: boolean;
    };

function topLevel(node: SyntaxNode) {
  while (node.parent && node.parent.name !== "Document") node = node.parent;
  return node;
}

function quoteLine(state: EditorState, line: { from: number; to: number }) {
  return /^ {0,3}>/u.test(
    state.sliceDoc(line.from, Math.min(line.to, line.from + 4)),
  );
}

const alertEnds = new WeakMap<EditorState["doc"], Map<number, number>>();

function alertMarker(state: EditorState, block: SyntaxNode) {
  if (block.name !== "Blockquote") return null;
  const row = state.doc.lineAt(block.from);
  const match = alertHeader.exec(row.text);
  if (!match) return null;
  const from = row.from + match[1]!.length;
  return {
    row,
    from,
    to: from + match[2]!.length,
    current: match[2]!.toLowerCase() as MarkdownAlertKind,
  };
}

export function alertAtSelection(
  state: EditorState,
  tree: Tree,
): AlertMarker | null {
  const { main, ranges } = state.selection;
  if (
    ranges.length !== 1 ||
    !state.facet(editingMarkdownProfile).features.alerts
  )
    return null;
  const at = main.empty ? main.head : main.from + 1;
  const right = topLevel(tree.resolve(at, 1));
  const block =
    right.name === "Document" ? topLevel(tree.resolve(at, -1)) : right;
  const marker = alertMarker(state, block);
  if (!marker) return null;
  let cache = alertEnds.get(state.doc);
  if (!cache) alertEnds.set(state.doc, (cache = new Map<number, number>()));
  let end = cache.get(marker.row.from);
  if (end === undefined) {
    end = marker.row.to;
    // CommonMark also admits unmarked lazy continuations. The alert profile
    // only includes the contiguous explicitly quoted lines.
    for (let line = marker.row.number + 1; line <= state.doc.lines; line++) {
      const row = state.doc.line(line);
      if (!quoteLine(state, row)) break;
      end = row.to;
    }
    cache.set(marker.row.from, end);
  }
  return main.from >= marker.row.from && main.to <= end
    ? {
        operation: "edit",
        current: marker.current,
        from: marker.from,
        to: marker.to,
      }
    : null;
}

function canWrap(state: EditorState, block: SyntaxNode): boolean {
  if (block.name === "FencedCode")
    return block.getChildren("CodeMark").length > 1;
  if (block.name === "Blockquote") return !alertMarker(state, block);
  if (block.name === "Paragraph") {
    const firstLine = state.doc.lineAt(block.from);
    return !/^ {0,3}\[\^[^\]]+\]:/u.test(firstLine.text);
  }
  return /^(?:ATXHeading[1-6]|SetextHeading[12]|BulletList|OrderedList|Table|CodeBlock|HorizontalRule)$/u.test(
    block.name,
  );
}

export function prepareMarkdownAlert(
  state: EditorState,
): MarkdownAlertTarget | null {
  const { main, ranges } = state.selection;
  if (
    state.readOnly ||
    ranges.length !== 1 ||
    !state.facet(editingMarkdownProfile).features.alerts
  )
    return null;
  const row = state.doc.lineAt(main.empty ? main.head : main.to - 1);
  const tree = ensureSyntaxTree(
    state,
    Math.min(state.doc.length, row.to + 1),
    50,
  );
  if (!tree) return null;
  const existing = alertAtSelection(state, tree);
  if (existing) return existing;

  if (main.empty) {
    let node = topLevel(tree.resolve(main.head, 1));
    if (node.name === "Document" && row.text.trim())
      node = topLevel(tree.resolve(main.head, -1));
    if (
      ["HTMLBlock", "CommentBlock", "ProcessingInstructionBlock"].includes(
        node.name,
      ) ||
      (node.name === "FencedCode" && node.getChildren("CodeMark").length < 2)
    )
      return null;
    const at = node.name === "Document" ? row.to : state.doc.lineAt(node.to).to;
    return at >= tree.length && tree.length < state.doc.length
      ? null
      : { operation: "insert", current: null, at };
  }

  const blocks: SyntaxNode[] = [];
  tree.iterate({
    from: main.from,
    to: main.to,
    enter(node) {
      if (node.name === "Document") return;
      if (node.from < main.to && node.to > main.from) blocks.push(node.node);
      return false;
    },
  });
  const first = blocks[0],
    last = blocks.at(-1);
  if (!first || !last || blocks.some((block) => !canWrap(state, block)))
    return null;
  if (last.to >= tree.length && tree.length < state.doc.length) return null;
  return {
    operation: "wrap",
    current: null,
    from: state.doc.lineAt(first.from).from,
    to: state.doc.lineAt(last.to).to,
    quoted: first === last && first.name === "Blockquote",
  };
}

export function createMarkdownAlertEdit(
  state: EditorState,
  kind: MarkdownAlertKind,
): TransactionSpec | null {
  const target = prepareMarkdownAlert(state);
  if (!target || !alertKinds.has(kind)) return null;
  const base = {
    annotations: isolateHistory.of("full"),
    scrollIntoView: true,
    userEvent: "input.alert",
  };
  const type = kind.toUpperCase();
  if (target.operation === "edit") {
    if (kind === target.current) return { selection: state.selection };
    const changes = state.changes({
      from: target.from,
      to: target.to,
      insert: type,
    });
    const map = (at: number) =>
      at >= target.from && at <= target.to
        ? target.from + Math.min(at - target.from, type.length)
        : changes.mapPos(at);
    const { main } = state.selection;
    return {
      ...base,
      changes,
      selection: EditorSelection.single(map(main.anchor), map(main.head)),
    };
  }
  const header = `> [!${type}]`;
  if (target.operation === "insert") {
    const content = `${header}\n> `;
    const part = insertStandaloneBlock(
      state,
      EditorSelection.cursor(target.at),
      content,
      content.length,
    );
    return {
      ...base,
      changes: part.changes,
      selection: EditorSelection.create([part.range]),
    };
  }

  const first = state.doc.lineAt(target.from),
    last = state.doc.lineAt(target.to);
  const before =
    first.number > 1 && state.doc.line(first.number - 1).text.trim()
      ? "\n"
      : "";
  const changes: ChangeSpec[] = [];
  for (let number = first.number; number <= last.number; number++) {
    const row = state.doc.line(number);
    const prefix =
      target.quoted && quoteLine(state, row) ? "" : row.length ? "> " : ">";
    const insert =
      number === first.number ? `${before}${header}\n${prefix}` : prefix;
    if (insert)
      changes.push({ from: row.from, insert: Text.of(insert.split("\n")) });
  }
  if (
    last.number < state.doc.lines &&
    state.doc.line(last.number + 1).text.trim()
  )
    changes.push({ from: target.to, insert: Text.of(["", ""]) });
  const mapped = state.changes(changes);
  const { main } = state.selection;
  const from = mapped.mapPos(Math.max(main.from, target.from), 1);
  const to = mapped.mapPos(Math.min(main.to, target.to), -1);
  return {
    ...base,
    changes: mapped,
    selection: EditorSelection.single(
      main.anchor <= main.head ? from : to,
      main.anchor <= main.head ? to : from,
    ),
  };
}
