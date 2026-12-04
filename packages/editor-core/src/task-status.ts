import { ensureSyntaxTree } from "@codemirror/language";
import { isolateHistory } from "@codemirror/commands";
import { type EditorState, type TransactionSpec } from "@codemirror/state";
import { lineContentStart } from "./container-prefix.js";

interface Marker {
  readonly from: number;
  readonly checked: boolean;
}
const cache = new WeakMap<EditorState, readonly Marker[]>();

function selectedMarkers(state: EditorState): readonly Marker[] {
  const previous = cache.get(state);
  if (previous) return previous;
  const end = Math.max(...state.selection.ranges.map((r) => r.to));
  const tree = ensureSyntaxTree(state, Math.min(state.doc.length, end + 1), 25);
  if (!tree) return [];
  const markers = new Map<number, Marker>();
  for (const range of state.selection.ranges) {
    const first = state.doc.lineAt(range.from).number;
    const last = state.doc.lineAt(
      !range.empty && range.to === state.doc.lineAt(range.to).from
        ? range.to - 1
        : range.to,
    ).number;
    if (last - first > 10_000) return [];
    for (let n = first; n <= last; n++) {
      const line = state.doc.line(n);
      // Indentation belongs to the ancestor item in the parse tree. Prefer
      // markers actually on the selected line before resolving its body.
      let markedLine = false;
      if (!range.empty)
        tree.iterate({
          from: line.from,
          to: line.to,
          enter(candidate) {
            if (
              candidate.name !== "TaskMarker" ||
              candidate.from < line.from ||
              candidate.to > line.to
            )
              return;
            const text = state.doc.sliceString(candidate.from, candidate.to);
            if (/^\[[ xX]\]$/u.test(text)) {
              markers.set(candidate.from, {
                from: candidate.from,
                checked: text[1] !== " ",
              });
              markedLine = true;
            }
          },
        });
      if (markedLine) continue;
      const at = Math.min(
        line.to,
        Math.max(
          lineContentStart(state, line, tree),
          range.empty ? range.head : range.from,
        ),
      );
      let node = tree.resolve(at, at === line.to ? -1 : 1);
      while (node.parent && node.name !== "Task" && node.name !== "ListItem") {
        if (
          ["FencedCode", "CodeBlock", "HTMLBlock", "Table"].includes(node.name)
        )
          break;
        node = node.parent;
      }
      // At the list prefix the parser resolves outside Task. Read only a
      // TaskMarker on this selected line, never a descendant task's marker.
      const task =
        node.name === "Task"
          ? node
          : node.name === "ListItem"
            ? node.getChild("Task")
            : null;
      const marker = task?.getChild("TaskMarker");
      if (marker) {
        const text = state.doc.sliceString(marker.from, marker.to);
        if (/^\[[ xX]\]$/u.test(text))
          markers.set(marker.from, {
            from: marker.from,
            checked: text[1] !== " ",
          });
      }
    }
  }
  const result = [...markers.values()].sort((a, b) => a.from - b.from);
  cache.set(state, result);
  return result;
}

export function getTaskStatusAvailability(state: EditorState) {
  const markers = state.readOnly ? [] : selectedMarkers(state);
  return {
    complete: markers.some((m) => !m.checked),
    incomplete: markers.some((m) => m.checked),
  };
}

export function createTaskStatusTransaction(
  state: EditorState,
  checked: boolean,
): TransactionSpec | null {
  if (state.readOnly) return null;
  const changes = selectedMarkers(state)
    .filter((m) => m.checked !== checked)
    .map((m) => ({
      from: m.from + 1,
      to: m.from + 2,
      insert: checked ? "x" : " ",
    }));
  if (!changes.length) return null;
  return {
    changes,
    selection: state.selection,
    annotations: isolateHistory.of("full"),
    userEvent: "input.task-status",
  };
}
