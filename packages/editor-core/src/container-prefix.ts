import { syntaxTree } from "@codemirror/language";
import { countColumn, type EditorState } from "@codemirror/state";

type Node = ReturnType<ReturnType<typeof syntaxTree>["resolveInner"]>;

/** Skip parsed leading syntax, including interleaved list and quote markers. */
export function lineContentStart(
  state: EditorState,
  line: { from: number; to: number },
  tree: ReturnType<typeof syntaxTree> = syntaxTree(state),
): number {
  const marks: { from: number; to: number }[] = [];
  tree.iterate({
    from: line.from,
    to: line.to,
    enter(node) {
      if (
        ["ListMark", "QuoteMark", "TaskMarker", "HeaderMark"].includes(
          node.name,
        )
      )
        marks.push({ from: node.from, to: node.to });
    },
  });
  let at = line.from;
  for (const mark of marks.sort((a, b) => a.from - b.from)) {
    if (!/^[ \t]*$/u.test(state.doc.sliceString(at, mark.from))) break;
    at = mark.to;
  }
  while (at < line.to && /[ \t]/u.test(state.doc.sliceString(at, at + 1))) at++;
  return at;
}

/** Keep outer items as indentation; continue the innermost parsed container. */
export function containerBreakText(
  state: EditorState,
  node: Node,
  kind: "paragraph" | "line",
  numberOffset = 0,
): string | null {
  const containers: Node[] = [];
  for (let parent = node.parent; parent; parent = parent.parent)
    if (["ListItem", "Blockquote"].includes(parent.name))
      containers.push(parent);
  const inner = containers[0];
  if (!inner) return null;
  let first = state.doc.lineAt(node.from);
  let end = node.from;
  let task = node.name === "Task" ? node.getChild("TaskMarker") : null;
  if (task) end = task.to;
  // A later paragraph in an item has no marker on its physical first line.
  if (
    kind === "paragraph" &&
    inner.name === "ListItem" &&
    state.doc.lineAt(inner.from).number < first.number
  ) {
    first = state.doc.lineAt(inner.from);
    const mark = inner.getChild("ListMark");
    if (!mark) return null;
    task = inner.getChild("Task")?.getChild("TaskMarker") ?? null;
    end = task?.to ?? mark.to;
  }
  while (
    node.name !== "CodeBlock" &&
    end < first.to &&
    /[ \t]/u.test(state.doc.sliceString(end, end + 1))
  )
    end++;
  const source = state.doc.sliceString(first.from, end);
  const edits: { from: number; to: number; text: string }[] = [];
  for (const container of containers) {
    if (container.name !== "ListItem") continue;
    const mark = container.getChild("ListMark");
    if (!mark || mark.from < first.from || mark.to > end) continue;
    const from = mark.from - first.from,
      to = mark.to - first.from;
    const marker = source.slice(from, to);
    if (
      kind === "paragraph" &&
      container.from === inner.from &&
      inner.name === "ListItem"
    ) {
      const numbered = /^(\d+)([.)])$/u.exec(marker);
      if (numbered)
        edits.push({
          from,
          to,
          text: String(Number(numbered[1]) + 1 + numberOffset) + numbered[2],
        });
    } else
      edits.push({
        from,
        to,
        text: " ".repeat(
          countColumn(source.slice(0, to), state.tabSize) -
            countColumn(source.slice(0, from), state.tabSize),
        ),
      });
  }
  if (
    task &&
    kind === "paragraph" &&
    inner.name === "ListItem" &&
    task.from >= first.from &&
    task.to <= end
  )
    edits.push({
      from: task.from - first.from,
      to: task.to - first.from,
      text: "[ ]",
    });
  if (task && kind === "line" && task.from >= first.from && task.to <= end)
    edits.push({
      from: task.from - first.from,
      to: end - first.from,
      text: "",
    });
  let prefix = source;
  for (const edit of edits.sort((a, b) => b.from - a.from))
    prefix = prefix.slice(0, edit.from) + edit.text + prefix.slice(edit.to);
  return kind === "paragraph" && inner.name === "Blockquote"
    ? "\n" + prefix.trimEnd() + "\n" + prefix
    : "\n" + prefix;
}

/** Match the existing Markdown command's contiguous-sibling numbering rule. */
export function orderedContainerSiblings(state: EditorState, node: Node) {
  let item: Node | null = node.parent;
  while (item && !["ListItem", "Blockquote"].includes(item.name))
    item = item.parent;
  if (item?.name !== "ListItem" || item.parent?.name !== "OrderedList")
    return null;
  const marker = item.getChild("ListMark");
  if (!marker) return null;
  let previous = Number(state.doc.sliceString(marker.from, marker.to - 1));
  const siblings: { from: number; to: number; number: number }[] = [];
  for (let next = item.nextSibling; next; next = next.nextSibling) {
    if (next.name !== "ListItem") continue;
    const mark = next.getChild("ListMark");
    if (!mark) break;
    const number = Number(state.doc.sliceString(mark.from, mark.to - 1));
    if (number !== previous + 1) break;
    siblings.push({ from: mark.from, to: mark.to - 1, number });
    previous = number;
  }
  return { from: marker.from, siblings };
}
