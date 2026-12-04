import { ensureSyntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import { containerBreakText, lineContentStart } from "./container-prefix.js";
import { literalBlockAt } from "./literal-block.js";

type Node = NonNullable<ReturnType<typeof ensureSyntaxTree>>["topNode"];
const prose = (node: Node) =>
  ["Paragraph", "Task"].includes(node.name) ||
  /^(?:ATXHeading[1-6]|SetextHeading[12])$/u.test(node.name);
interface ProsePasteContext {
  node: Node;
  inner: Node | undefined;
  continuation: string;
  original: string;
  body: number;
}

/** Parsed identity and prefixes for a prose insertion, including lazy lines. */
export function prosePasteContext(
  state: EditorState,
  at: number,
  bias: -1 | 1,
): ProsePasteContext | null {
  if (literalBlockAt(state, at, bias)) return null;
  const line = state.doc.lineAt(at);
  const tree = ensureSyntaxTree(state, Math.min(state.doc.length, at + 1), 50);
  if (!tree) return null;
  let node: Node | null = tree.resolve(at, bias);
  while (node && !prose(node)) {
    if (["InlineCode", "FencedCode", "CodeBlock", "Table"].includes(node.name))
      return null;
    node = node.parent;
  }
  if (!node) {
    // An empty marked container has no prose child yet.
    let container: Node | null = tree.resolve(at, -1);
    while (container && !["ListItem", "Blockquote"].includes(container.name))
      container = container.parent;
    if (
      !container ||
      at !== line.to ||
      lineContentStart(state, line, tree) !== at
    )
      return null;
    node = container;
  }
  const parents: Node[] = [];
  for (let parent: Node | null = node; parent; parent = parent.parent)
    if (["ListItem", "Blockquote"].includes(parent.name)) parents.push(parent);
  const inner = parents[0];
  const body = lineContentStart(state, line, tree);
  let continuation = containerBreakText(state, node, "line")?.slice(1) ?? "";
  // The generic break helper starts at a prose child's first physical line.
  // Empty containers instead need the marker-bearing line itself.
  if (!prose(node) && inner) {
    const source = state.doc.sliceString(line.from, body);
    const marks: { from: number; to: number }[] = [];
    for (const parent of parents) {
      const mark =
        parent.name === "ListItem" ? parent.getChild("ListMark") : null;
      if (mark && mark.from >= line.from && mark.to <= body)
        marks.push({ from: mark.from - line.from, to: mark.to - line.from });
    }
    continuation = source;
    for (const mark of marks.sort((a, b) => b.from - a.from))
      continuation =
        continuation.slice(0, mark.from) +
        " ".repeat(mark.to - mark.from) +
        continuation.slice(mark.to);
  }
  let original = state.doc.sliceString(line.from, body);
  // A retained right item may begin on an unmarked continuation paragraph.
  if (inner?.name === "ListItem") {
    const first = state.doc.lineAt(inner.from);
    const mark = inner.getChild("ListMark");
    if (mark) {
      const task = inner.getChild("Task")?.getChild("TaskMarker");
      let end = task?.to ?? mark.to;
      while (
        end < first.to &&
        /[ \t]/u.test(state.doc.sliceString(end, end + 1))
      )
        end++;
      original = state.doc.sliceString(first.from, end);
      if (/^(?:ATXHeading[1-6]|SetextHeading[12])$/u.test(node.name))
        original += "#".repeat(Number(node.name.slice(-1))) + " ";
    }
  }
  return { node, inner, continuation, original, body };
}

/** Keep pasted block lines inside the current item/quote, independently styled. */
export function containerBlockPaste(
  state: EditorState,
  original: EditorState,
  id: number,
  at: number,
  value: string,
): { text: string; caret: number } | null {
  const range = original.selection.ranges[id]!;
  const start = prosePasteContext(original, range.from, range.empty ? -1 : 1);
  if (!start) return null;
  const end = range.empty ? start : prosePasteContext(original, range.to, -1);
  const current = prosePasteContext(state, at, -1);
  if (!current) return null;
  const continuation = start.continuation;
  const sameContainer =
    start.inner?.from === end?.inner?.from &&
    start.inner?.to === end?.inner?.to;
  const rightNode = end?.node ?? start.node;
  const rightPrefix = !sameContainer
    ? (end?.original ?? continuation)
    : /^(?:ATXHeading[1-6]|SetextHeading[12])$/u.test(rightNode.name)
      ? continuation + "#".repeat(Number(rightNode.name.slice(-1))) + " "
      : continuation;
  const left = state.doc.sliceString(Math.min(at, current.body), at);
  const gap = "\n" + continuation.trimEnd() + "\n";
  const before = left.trim() ? gap + continuation : "";
  const body = value
    .split("\n")
    .map((text, index) =>
      index === 0
        ? text
        : (text.trim() ? continuation : continuation.trimEnd()) + text,
    )
    .join("\n");
  const after = gap + rightPrefix;
  return {
    text: before + body + after,
    caret: before.length + body.length + after.length,
  };
}
