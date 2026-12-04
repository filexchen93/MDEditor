import { ensureSyntaxTree } from "@codemirror/language";
import {
  countColumn,
  type ChangeSet,
  type EditorState,
} from "@codemirror/state";
import { collectMarkdownExtensionRanges } from "@mdeditor/markdown";
import { collectContainerLines } from "./container-presentation.js";
import { containerBreakText } from "./container-prefix.js";
import { editingMarkdownProfile } from "./editing-context.js";
import { readContainerSource } from "./container-source.js";

type Tree = NonNullable<ReturnType<typeof ensureSyntaxTree>>;
type Node = Tree["topNode"];

export function indentedCodePrefixEnd(
  state: EditorState,
  line: { from: number; to: number },
  outer: number,
): number {
  const start = countColumn(state.doc.sliceString(line.from, outer), 4);
  let column = start;
  let body = outer;
  while (body < line.to && column < start + 4) {
    const space = state.doc.sliceString(body, body + 1);
    if (space !== " " && space !== "\t") break;
    column += space === "\t" ? 4 - (column % 4) : 1;
    body++;
  }
  return body;
}

export interface LiteralBlock {
  readonly node: Node;
  readonly from: number;
  readonly to: number;
  readonly continuation: string;
  readonly prefixes: ReadonlyMap<number, number>;
  readonly leading?: string;
  readonly projected?: boolean;
  readonly singleLineMath?: boolean;
}

/** Find the nearest literal block without climbing through its containers. */
export function literalBlockAt(
  state: EditorState,
  at: number,
  bias: -1 | 1 = 1,
  whole = false,
): LiteralBlock | null {
  const started = performance.now();
  let tree = ensureSyntaxTree(state, Math.min(state.doc.length, at + 1), 50);
  if (!tree) return null;
  let node = tree.resolve(at, bias);
  let projected = false;
  while (
    node.parent &&
    !["FencedCode", "CodeBlock", "Paragraph", "Task"].includes(node.name)
  )
    node = node.parent;
  if (node.name !== "CodeBlock") {
    let other = tree.resolve(at, bias === 1 ? -1 : 1);
    while (other.parent && other.name !== "CodeBlock") other = other.parent;
    if (other.name === "CodeBlock" && (at === other.from || at === other.to))
      node = other;
  }
  // Empty indented rows are omitted from the tree until content is typed.
  // Probe one character in an undispatched immutable state so the grammar
  // decides container ownership and whether a paragraph can be interrupted.
  const row = state.doc.lineAt(at);
  if (!["CodeBlock", "FencedCode"].includes(node.name) && row.length <= 32768) {
    const outer =
      collectContainerLines(state, tree, row.from, row.to)[0]?.prefixTo ??
      row.from;
    const prefix = state.doc.sliceString(row.from, at);
    if (
      at >= outer &&
      /^[ \t]*$/u.test(state.doc.sliceString(outer, row.to)) &&
      countColumn(prefix, 4) >=
        countColumn(state.doc.sliceString(row.from, outer), 4) + 4
    ) {
      const remaining = 50 - (performance.now() - started);
      if (remaining > 0) {
        const probe = state.update({
          changes: { from: at, insert: "x" },
          filter: false,
        }).state;
        const probeTree = ensureSyntaxTree(probe, at + 1, remaining);
        if (probeTree) {
          let candidate = probeTree.resolve(at, 1);
          while (candidate.parent && candidate.name !== "CodeBlock")
            candidate = candidate.parent;
          if (candidate.name === "CodeBlock") {
            tree = probeTree;
            node = candidate;
            projected = true;
          }
        }
      }
    }
  }
  if (!["FencedCode", "CodeBlock", "Paragraph", "Task"].includes(node.name))
    return null;
  const prose = ["Paragraph", "Task"].includes(node.name);
  if (prose && node.to - node.from > 32768) return null;
  if (prose && !state.doc.sliceString(node.from, node.to).includes("$$"))
    return null;
  const prefixes = new Map(
    collectContainerLines(
      state,
      tree,
      prose || whole
        ? node.name === "CodeBlock"
          ? state.doc.lineAt(node.from).from
          : node.from
        : state.doc.lineAt(at).from,
      prose || whole ? node.to : state.doc.lineAt(at).to,
    ).map((line) => [line.from, line.prefixTo]),
  );
  let continuation =
    node.name === "CodeBlock"
      ? (containerBreakText(state, node, "line")?.slice(1) ??
        state.doc.sliceString(state.doc.lineAt(node.from).from, node.from))
      : (containerBreakText(state, node, "line")?.slice(1) ?? "");
  let leading: string | undefined;
  let singleLineMath = false;
  let from = node.from,
    to = Math.min(node.to - (projected ? 1 : 0), state.doc.length);
  if (node.name === "FencedCode") {
    const first = state.doc.lineAt(node.from),
      marks = node.getChildren("CodeMark");
    const closing =
      marks.length > 1 ? state.doc.lineAt(marks.at(-1)!.from) : null;
    from = Math.min(node.to, first.to + 1);
    to = closing ? Math.max(from, closing.from - 1) : node.to;
  } else if (node.name === "CodeBlock") {
    const first = state.doc.lineAt(whole ? node.from : at).number;
    const last = state.doc.lineAt(whole ? to : at).number;
    for (let number = first; number <= last; number++) {
      const row = state.doc.line(number);
      const outer = prefixes.get(row.from) ?? row.from;
      const target = countColumn(state.doc.sliceString(row.from, outer), 4) + 4;
      const body = indentedCodePrefixEnd(state, row, outer);
      prefixes.set(row.from, body);
      if (
        state.doc.lineAt(at).number === number &&
        at === row.to &&
        /^[ \t]*$/u.test(state.doc.sliceString(outer, row.to)) &&
        countColumn(row.text, 4) < target
      ) {
        const existing = state.doc.sliceString(row.from, at);
        leading = continuation.startsWith(existing)
          ? continuation.slice(existing.length)
          : " ".repeat(target - countColumn(existing, 4));
      }
    }
  } else {
    const local = readContainerSource(state, tree, node.from, node.to),
      source = local.source;
    if (
      !source.includes("$$") ||
      !collectMarkdownExtensionRanges(
        source,
        state.facet(editingMarkdownProfile),
      ).some(
        (range) =>
          range.kind === "block-math" &&
          range.from === 0 &&
          range.to === source.length,
      )
    )
      return null;
    const opening = /^ {0,3}\$\$[ \t]*(?:\n)?/u.exec(source)!;
    const closing = /(?:\n)?[ \t]*\$\$[ \t]*$/u.exec(source)!;
    singleLineMath = !source.includes("\n");
    if (singleLineMath && continuation.includes("\t")) {
      let column = 0;
      continuation = [...continuation]
        .map((character, index, characters) => {
          if (character !== "\t") {
            column++;
            return character;
          }
          const width = 4 - (column % 4);
          column += width;
          // Initial quote syntax consumes a space, while continuation syntax
          // also consumes a tab. Reserve that quote space before list indent.
          return " ".repeat(width + (characters[index - 1] === ">" ? 1 : 0));
        })
        .join("");
    }
    from = local.position(
      singleLineMath
        ? /^ {0,3}\$\$/u.exec(source)![0].length
        : opening[0].length,
    );
    to = local.position(
      singleLineMath ? source.lastIndexOf("$$") : closing.index,
    );
    // A parsed math fence's closing line already has a valid continuation.
    // Reuse its outer prefix, including list indentation after quote tabs.
    const closingLine = state.doc.lineAt(node.to);
    if (closingLine.number > state.doc.lineAt(node.from).number)
      continuation = state.doc.sliceString(
        closingLine.from,
        prefixes.get(closingLine.from) ?? closingLine.from,
      );
  }
  const line = state.doc.lineAt(at);
  return at >= from && at <= to && at >= (prefixes.get(line.from) ?? line.from)
    ? {
        node,
        from,
        to,
        continuation,
        prefixes,
        leading,
        projected,
        singleLineMath,
      }
    : null;
}

/** Keep a single-line formula's body literal when an edit adds physical lines. */
export function promoteSingleLineMath(
  state: EditorState,
  base: ChangeSet,
): {
  changes: ChangeSet;
  position: (at: number, association?: -1 | 1) => number;
  originalPosition: (at: number, association?: -1 | 1) => number;
} {
  const blocks = new Map<number, LiteralBlock>();
  base.iterChanges((from, to, _a, _b, insert) => {
    if (insert.lines === 1 && from === to) return;
    const block = literalBlockAt(state, from);
    if (
      block?.singleLineMath &&
      to <= block.to &&
      (insert.lines > 1 || to > from)
    )
      blocks.set(block.node.from, block);
  });
  if (!blocks.size)
    return {
      changes: base,
      position: (at: number) => at,
      originalPosition: (at: number, association: -1 | 1 = 1) =>
        base.mapPos(at, association),
    };
  const candidate = state.update({ changes: base, filter: false }).state;
  const edits: { from: number; insert: string }[] = [];
  const bodies: { from: number; to: number; prefix: string }[] = [];
  for (const block of blocks.values()) {
    const from = base.mapPos(block.from, -1),
      to = base.mapPos(block.to, 1);
    const body = candidate.doc.sliceString(from, to);
    if (body && !body.includes("\n")) continue;
    const prefix = "\n" + block.continuation;
    edits.push({ from, insert: prefix }, { from: to, insert: prefix });
    bodies.push({ from, to, prefix });
  }
  const repair = candidate.changes(edits.sort((a, b) => a.from - b.from));
  const mappedBodies = bodies.map((body) => ({
    ...body,
    start: repair.mapPos(body.from, -1) + body.prefix.length,
    end:
      body.from === body.to
        ? repair.mapPos(body.from, -1) + body.prefix.length
        : repair.mapPos(body.to, -1),
  }));
  const position = (at: number, association: -1 | 1 = 1) => {
    const mapped = repair.mapPos(at, association);
    const body = mappedBodies.find((body) => at >= body.from && at <= body.to);
    return body ? Math.max(body.start, Math.min(body.end, mapped)) : mapped;
  };
  return {
    changes: base.compose(repair),
    position,
    originalPosition: (at: number, association: -1 | 1 = 1) =>
      position(base.mapPos(at, association), association),
  };
}

/** Prefix only inserted physical lines; payload spaces, tabs and > stay literal. */
export function literalInputText(
  state: EditorState,
  at: number,
  value: string,
): string {
  const block = literalBlockAt(
    state,
    at,
    at > state.doc.lineAt(at).from ? -1 : 1,
  );
  return value && block
    ? (block.leading ?? "") +
        (block.continuation
          ? value.replace(/\n/gu, "\n" + block.continuation)
          : value)
    : value;
}
