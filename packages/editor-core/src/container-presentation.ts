import { countColumn, type EditorState } from "@codemirror/state";
import type { syntaxTree } from "@codemirror/language";

type Tree = ReturnType<typeof syntaxTree>;
type Node = ReturnType<Tree["resolveInner"]>;
interface Container {
  kind: "quote" | "list";
  node: Node;
  width: number;
  sourceWidth: number;
  task: Node | null;
}
export interface ContainerLine {
  readonly from: number;
  readonly prefixTo: number;
  readonly indent: number;
  readonly quoteOffsets: readonly number[];
  readonly listDepth: number;
  readonly markers: readonly {
    from: number;
    source: string;
    label: string;
    offset: number;
    width: number;
    task: boolean;
  }[];
}

/** Derived line geometry and exact prefix transport; never rewrites Markdown. */
export function collectContainerLines(
  state: EditorState,
  tree: Tree,
  from: number,
  to: number,
  owner?: Node,
): readonly ContainerLine[] {
  const ancestors = owner ? new Set<string>() : null;
  for (let node = owner; node; node = node.parent ?? undefined)
    if (["Blockquote", "ListItem"].includes(node.name))
      ancestors!.add(`${node.name}:${node.from}:${node.to}`);
  const paths = new Map<number, Container[]>();
  const listWidths = new Map<number, number>();
  const quotes = new Map<number, Node[]>();
  tree.iterate({
    from: state.doc.lineAt(from).from,
    to,
    enter(node) {
      if (node.name === "QuoteMark") {
        const line = state.doc.lineAt(node.from).from;
        const marks = quotes.get(line) ?? [];
        marks.push(node.node);
        quotes.set(line, marks);
        return;
      }
      if (!["Blockquote", "ListItem"].includes(node.name)) return;
      if (ancestors && !ancestors.has(`${node.name}:${node.from}:${node.to}`))
        return;
      const list = node.name === "ListItem";
      const mark = list ? node.node.getChild("ListMark") : null;
      let sourceWidth = 0;
      let width = 1.1;
      if (list && mark) {
        const first = state.doc.lineAt(mark.from);
        let body = mark.to;
        while (
          body < first.to &&
          /[ \t]/u.test(state.doc.sliceString(body, body + 1))
        )
          body++;
        const gap =
          countColumn(state.doc.sliceString(first.from, body), state.tabSize) -
          countColumn(
            state.doc.sliceString(first.from, mark.to),
            state.tabSize,
          );
        sourceWidth =
          countColumn(
            state.doc.sliceString(first.from, mark.to),
            state.tabSize,
          ) -
          countColumn(
            state.doc.sliceString(first.from, node.from),
            state.tabSize,
          ) +
          (gap >= 1 && gap <= 4 ? gap : 1);
        const parent = node.node.parent!;
        let shared = listWidths.get(parent.from);
        if (shared === undefined) {
          shared = 2;
          // First/last markers give stable columns for normal numbering without
          // walking an entire long list again after every keystroke.
          for (const item of [parent.getChild("ListItem"), parent.lastChild]) {
            if (!item || item.name !== "ListItem") continue;
            const sibling = item.getChild("ListMark");
            if (sibling)
              shared = Math.max(
                shared,
                (sibling.to - sibling.from) * 0.6 + 0.6,
              );
          }
          listWidths.set(parent.from, shared);
        }
        width = Math.max(shared, (mark.to - mark.from) * 0.6 + 0.6);
      }
      const container: Container = {
        kind: list ? "list" : "quote",
        node: node.node,
        width,
        sourceWidth,
        task: list
          ? (node.node.getChild("Task")?.getChild("TaskMarker") ?? null)
          : null,
      };
      const first = state.doc.lineAt(Math.max(from, node.from)).number;
      const last = state.doc.lineAt(
        Math.max(Math.max(from, node.from), Math.min(to, node.to) - 1),
      ).number;
      for (let number = first; number <= last; number++) {
        const line = state.doc.line(number);
        const path = paths.get(line.from) ?? [];
        path.push(container);
        paths.set(line.from, path);
      }
    },
  });

  return [...paths].map(([lineFrom, path]) => {
    const line = state.doc.lineAt(lineFrom);
    let at = line.from;
    let indent = 0;
    const quoteOffsets: number[] = [];
    const quoteMarks = quotes.get(line.from) ?? [];
    let quoteIndex = 0;
    const markers: ContainerLine["markers"][number][] = [];
    for (const container of path) {
      if (container.kind === "quote") {
        quoteOffsets.push(indent);
        const mark = quoteMarks[quoteIndex++];
        if (mark && /^[ \t]*$/u.test(state.doc.sliceString(at, mark.from))) {
          at = mark.to;
          if (/[ \t]/u.test(state.doc.sliceString(at, at + 1))) at++;
        }
      } else {
        const mark = container.node.getChild("ListMark");
        if (mark && mark.from >= line.from && mark.to <= line.to) {
          const source = state.doc.sliceString(mark.from, mark.to);
          markers.push({
            from: mark.from,
            source,
            label: /^[-+*]$/u.test(source) ? "•" : source,
            offset: indent,
            width: container.width,
            task: false,
          });
          at = mark.to;
          const target =
            countColumn(
              state.doc.sliceString(line.from, container.node.from),
              state.tabSize,
            ) + container.sourceWidth;
          while (
            at < line.to &&
            /[ \t]/u.test(state.doc.sliceString(at, at + 1)) &&
            countColumn(state.doc.sliceString(line.from, at), state.tabSize) <
              target
          )
            at++;
        } else {
          const target =
            countColumn(state.doc.sliceString(line.from, at), state.tabSize) +
            container.sourceWidth;
          while (
            at < line.to &&
            /[ \t]/u.test(state.doc.sliceString(at, at + 1)) &&
            countColumn(state.doc.sliceString(line.from, at), state.tabSize) <
              target
          )
            at++;
        }
      }
      indent += container.width;
      if (container.task) {
        const task = container.task;
        if (task.from >= line.from && task.to <= line.to) {
          markers.push({
            from: task.from,
            source: state.doc.sliceString(task.from, task.to),
            label: "",
            offset: indent,
            width: 1.35,
            task: true,
          });
          at = task.to;
          if (/[ \t]/u.test(state.doc.sliceString(at, at + 1))) at++;
        }
        indent += 1.35;
      }
    }
    return {
      from: line.from,
      prefixTo: Math.min(at, line.to),
      indent,
      quoteOffsets,
      listDepth: path.filter((container) => container.kind === "list").length,
      markers,
    };
  });
}
