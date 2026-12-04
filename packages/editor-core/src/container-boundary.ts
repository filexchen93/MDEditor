import { countColumn, findColumn, type EditorState } from "@codemirror/state";
import { syntaxTree } from "@codemirror/language";
import { containerBreakText } from "./container-prefix.js";

type Node = ReturnType<ReturnType<typeof syntaxTree>["resolveInner"]>;

function containers(node: Node): Node[] {
  const path: Node[] = [];
  for (let parent = node.parent; parent; parent = parent.parent)
    if (["ListItem", "Blockquote"].includes(parent.name)) path.unshift(parent);
  return path;
}

function bodyColumn(state: EditorState, container: Node): number {
  const mark = container.getChild(
    container.name === "ListItem" ? "ListMark" : "QuoteMark",
  );
  if (!mark) return 0;
  const line = state.doc.lineAt(mark.from);
  let end = mark.to;
  if (container.name === "Blockquote") {
    if (end < line.to && /[ \t]/u.test(state.doc.sliceString(end, end + 1)))
      end++;
  } else {
    while (end < line.to && /[ \t]/u.test(state.doc.sliceString(end, end + 1)))
      end++;
  }
  return countColumn(state.doc.sliceString(line.from, end), state.tabSize);
}

/** Keep the common ancestors, then restart only the right container branch. */
export function retainedContainerBoundary(
  state: EditorState,
  first: Node,
  last: Node,
  raw: boolean,
): { gap: string; prefix: string } {
  const left = containers(first),
    right = containers(last);
  let shared = 0;
  while (
    shared < left.length &&
    shared < right.length &&
    left[shared]!.from === right[shared]!.from &&
    left[shared]!.to === right[shared]!.to
  )
    shared++;
  const continuation = containerBreakText(state, last, "line")?.slice(1) ?? "";
  const column = shared ? bodyColumn(state, right[shared - 1]!) : 0;
  const common = continuation.slice(
    0,
    findColumn(continuation, column, state.tabSize),
  );
  let prefix = continuation;
  for (const container of right.slice(shared)) {
    if (container.name !== "ListItem") continue;
    const mark = container.getChild("ListMark");
    if (!mark) continue;
    const line = state.doc.lineAt(mark.from);
    const fromColumn = countColumn(
      state.doc.sliceString(line.from, mark.from),
      state.tabSize,
    );
    const toColumn = countColumn(
      state.doc.sliceString(line.from, mark.to),
      state.tabSize,
    );
    const from = findColumn(prefix, fromColumn, state.tabSize),
      to = findColumn(prefix, toColumn, state.tabSize);
    prefix =
      prefix.slice(0, from) +
      state.doc.sliceString(mark.from, mark.to) +
      prefix.slice(to);
  }
  let shell = "";
  for (const container of right.slice(shared)) {
    if (container.name !== "ListItem") continue;
    const task = container.getChild("Task"),
      marker = task?.getChild("TaskMarker");
    if (!marker || (raw && last.name === "Task" && task!.from === last.from))
      continue;
    const text = state.doc.sliceString(marker.from, marker.to) + " ";
    if (
      !raw &&
      ["Paragraph", "Task"].includes(last.name) &&
      right.at(-1)!.from === container.from
    ) {
      prefix += text;
      continue;
    }
    const column = bodyColumn(state, container);
    shell +=
      prefix.slice(0, findColumn(prefix, column, state.tabSize)) +
      text +
      "\n" +
      continuation
        .slice(0, findColumn(continuation, column, state.tabSize))
        .trimEnd() +
      "\n";
    const mark = container.getChild("ListMark")!;
    const line = state.doc.lineAt(mark.from);
    const fromColumn = countColumn(
      state.doc.sliceString(line.from, mark.from),
      state.tabSize,
    );
    const toColumn = countColumn(
      state.doc.sliceString(line.from, mark.to),
      state.tabSize,
    );
    const from = findColumn(prefix, fromColumn, state.tabSize),
      to = findColumn(prefix, toColumn, state.tabSize);
    prefix =
      prefix.slice(0, from) +
      " ".repeat(toColumn - fromColumn) +
      prefix.slice(to);
  }
  if (!raw && /^ATXHeading[1-6]$/u.test(last.name))
    prefix += "#".repeat(Number(last.name.slice(-1))) + " ";
  return { gap: "\n" + common.trimEnd() + "\n", prefix: shell + prefix };
}
