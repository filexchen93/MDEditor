import { indentLess, insertTab, isolateHistory } from "@codemirror/commands";
import { ensureSyntaxTree, syntaxTreeAvailable } from "@codemirror/language";
import {
  countColumn,
  EditorSelection,
  Transaction,
  type ChangeSpec,
  type EditorState,
  type TransactionSpec,
} from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { collectContainerLines } from "./container-presentation.js";
import { lineContentStart } from "./container-prefix.js";
import { literalBlockAt } from "./literal-block.js";
import { protectedMathRanges } from "./editing-context.js";

type Tree = NonNullable<ReturnType<typeof ensureSyntaxTree>>;
type Node = Tree["topNode"];
export type ListIndentDirection = "indent" | "outdent";
interface Target {
  item: Node;
  range: number;
}
interface Plan {
  readonly recognized: boolean;
  readonly changes: readonly ChangeSpec[];
  readonly items: readonly Node[];
  readonly otherRanges: readonly number[];
  readonly available: boolean;
}
interface Selected {
  tree: Tree;
  targets: Target[];
  others: number[];
  plans: Partial<Record<ListIndentDirection, Plan>>;
}
const cache = new WeakMap<EditorState, Selected>();
const maximumItemCharacters = 2 * 1024 * 1024;
const maximumItemLines = 10_000;

function selectedItems(state: EditorState) {
  const end = Math.max(...state.selection.ranges.map((r) => r.to));
  let tree = ensureSyntaxTree(state, Math.min(state.doc.length, end + 1), 25);
  if (!tree) return null;
  const previous = cache.get(state);
  if (previous?.tree === tree) return previous;
  let targets: Target[] = [],
    others: number[] = [];
  const dollars = new Map<string, boolean>();
  for (let attempt = 0; attempt < 2; attempt++) {
    targets = [];
    others = [];
    for (const [id, range] of state.selection.ranges.entries()) {
      let found = false;
      const last = state.doc.lineAt(
        range.to > range.from && range.to === state.doc.lineAt(range.to).from
          ? range.to - 1
          : range.to,
      ).number;
      if (last - state.doc.lineAt(range.from).number > maximumItemLines)
        return null;
      for (let n = state.doc.lineAt(range.from).number; n <= last; n++) {
        const line = state.doc.line(n);
        const at = range.empty
          ? Math.max(range.head, lineContentStart(state, line, tree))
          : Math.min(
              line.to,
              Math.max(lineContentStart(state, line, tree), range.from),
            );
        let node = tree.resolve(at, at === line.to ? -1 : 1);
        let literal = false;
        while (node.name !== "ListItem" && node.parent) {
          if (
            [
              "FencedCode",
              "CodeBlock",
              "InlineCode",
              "Table",
              "HTMLBlock",
            ].includes(node.name)
          ) {
            literal = true;
            break;
          }
          node = node.parent;
        }
        if (literal || node.name !== "ListItem") continue;
        const identity = `${node.from}:${node.to}`;
        let hasDollars = dollars.get(identity);
        if (hasDollars === undefined) {
          hasDollars = false;
          // Stream rope chunks instead of copying or projecting a long item's body.
          for (
            const it = state.doc.iterRange(node.from, node.to);
            !it.next().done;
          )
            if (it.value.includes("$")) {
              hasDollars = true;
              break;
            }
          dollars.set(identity, hasDollars);
        }
        if (
          hasDollars &&
          (protectedMathRanges(state, at, at, tree).some(
            (span) => span.from < at && span.to > at,
          ) ||
            literalBlockAt(state, at))
        )
          continue;
        targets.push({ item: node, range: id });
        found = true;
      }
      if (!found) others.push(id);
    }
    const upto = Math.max(
      end,
      ...targets.map((t) => Math.min(state.doc.length, t.item.to + 1)),
    );
    if (syntaxTreeAvailable(state, upto)) break;
    tree = ensureSyntaxTree(state, upto, 25);
    if (!tree || attempt === 1) return null;
  }
  const result: Selected = { tree, targets, others, plans: {} };
  cache.set(state, result);
  return result;
}

function prefixAt(state: EditorState, tree: Tree, item: Node, owner: Node) {
  return new Map(
    collectContainerLines(state, tree, item.from, item.to, owner).map((row) => [
      row.from,
      row.prefixTo,
    ]),
  );
}
function column(state: EditorState, lineFrom: number, at: number) {
  return countColumn(state.doc.sliceString(lineFrom, at), state.tabSize);
}
function markerColumn(state: EditorState, tree: Tree, item: Node, owner: Node) {
  const mark = item.getChild("ListMark");
  if (!mark) return null;
  const line = state.doc.lineAt(mark.from);
  const prefix =
    collectContainerLines(state, tree, mark.from, mark.to, owner)[0]
      ?.prefixTo ?? line.from;
  return {
    mark,
    line,
    prefix,
    column:
      column(state, line.from, mark.from) - column(state, line.from, prefix),
  };
}
function contentWidth(state: EditorState, item: Node) {
  const mark = item.getChild("ListMark");
  if (!mark) return 0;
  const line = state.doc.lineAt(mark.from);
  let at = mark.to;
  while (at < line.to && /[ \t]/u.test(state.doc.sliceString(at, at + 1))) at++;
  const gap = column(state, line.from, at) - column(state, line.from, mark.to);
  return (
    column(state, line.from, mark.to) -
    column(state, line.from, mark.from) +
    (gap >= 1 && gap <= 4 ? gap : 1)
  );
}

function plan(state: EditorState, direction: ListIndentDirection): Plan {
  const none: Plan = {
    recognized: false,
    changes: [],
    items: [],
    otherRanges: [],
    available: false,
  };
  if (state.readOnly) return none;
  const selected = selectedItems(state);
  if (!selected || !selected.targets.length) return none;
  const previous = selected.plans[direction];
  if (previous) return previous;
  const result = buildPlan(state, direction, selected);
  selected.plans[direction] = result;
  return result;
}

function buildPlan(
  state: EditorState,
  direction: ListIndentDirection,
  selected: Selected,
): Plan {
  const none: Plan = {
    recognized: false,
    changes: [],
    items: [],
    otherRanges: [],
    available: false,
  };
  const { tree, targets } = selected;
  const unique = [
    ...new Map(
      targets.map((t) => [`${t.item.from}:${t.item.to}`, t.item]),
    ).values(),
  ].sort((a, b) => a.from - b.from || b.to - a.to);
  const roots = unique.filter(
    (item, i) =>
      !unique
        .slice(0, i)
        .some((parent) => parent.from <= item.from && parent.to >= item.to),
  );
  const otherRanges = selected.others.filter(
    (id) =>
      !roots.some(
        (item) =>
          state.selection.ranges[id]!.from >= item.from &&
          state.selection.ranges[id]!.to <= item.to,
      ),
  );
  const blocked = { ...none, recognized: true, items: roots, otherRanges };
  const operations: (() => ChangeSpec[])[] = [];
  for (const item of roots) {
    const first = state.doc.lineAt(item.from),
      last = state.doc.lineAt(Math.max(item.from, item.to - 1));
    if (
      item.to - item.from > maximumItemCharacters ||
      last.number - first.number > maximumItemLines
    )
      return blocked;
    const list = item.parent;
    if (!list) return blocked;
    let owner: Node = list,
      delta = 0,
      compact: { from: number; to: number } | null = null;
    if (direction === "indent") {
      let before = item.prevSibling;
      while (before && before.name !== "ListItem") before = before.prevSibling;
      // Adjacent selected items sink together under the preceding unselected item.
      while (
        before &&
        roots.some(
          (root) => root.from === before!.from && root.to === before!.to,
        )
      )
        before = before.prevSibling;
      if (!before || before.name !== "ListItem") return blocked;
      const own = markerColumn(state, tree, item, list),
        parent = markerColumn(state, tree, before, list);
      if (!own || !parent) return blocked;
      delta = parent.column + contentWidth(state, before) - own.column;
      if (delta <= 0) return blocked;
    } else {
      const parent = list.parent;
      // A quote is a separate container, not another list level.
      if (parent?.name !== "ListItem" || !parent.parent) return blocked;
      owner = parent.parent;
      const own = markerColumn(state, tree, item, owner),
        outer = markerColumn(state, tree, parent, owner);
      if (!own || !outer) return blocked;
      delta = own.column - outer.column;
      if (delta <= 0) return blocked;
      if (first.number === state.doc.lineAt(parent.from).number) {
        if (parent.getChild("Paragraph") || parent.getChild("Task"))
          return blocked;
        compact = { from: outer.mark.from, to: own.mark.from };
      }
    }
    operations.push(() => {
      const changes: ChangeSpec[] = [];
      const prefixes = prefixAt(state, tree, item, owner);
      for (let number = first.number; number <= last.number; number++) {
        const line = state.doc.line(number),
          at = prefixes.get(line.from) ?? line.from;
        if (compact && number === first.number) {
          changes.push({ ...compact, insert: "" });
          continue;
        }
        if (line.from === line.to || at === line.to) continue;
        if (direction === "indent")
          changes.push({ from: at, insert: " ".repeat(delta) });
        else {
          let to = at,
            removed = 0;
          const start = column(state, line.from, at);
          while (
            to < line.to &&
            /[ \t]/u.test(state.doc.sliceString(to, to + 1)) &&
            removed < delta
          ) {
            to++;
            removed = column(state, line.from, to) - start;
          }
          if (to > at)
            changes.push({
              from: at,
              to,
              insert: " ".repeat(Math.max(0, removed - delta)),
            });
        }
      }
      return changes;
    });
  }
  let changes: ChangeSpec[] | undefined;
  return {
    recognized: true,
    get changes() {
      return (changes ??= operations.flatMap((operation) => operation()));
    },
    items: roots,
    otherRanges,
    available: operations.length > 0,
  };
}

export function getListIndentAvailability(state: EditorState) {
  return {
    indent: plan(state, "indent").available,
    outdent: plan(state, "outdent").available,
  };
}

/** Prefix-only edits, with complete item subtrees and every selection mapped once. */
export function createListIndentTransaction(
  state: EditorState,
  direction: ListIndentDirection,
): TransactionSpec | null {
  const action = plan(state, direction);
  if (!action.available) return null;
  const changes = state.changes(action.changes);
  return {
    changes,
    selection: state.selection.map(changes),
    annotations: isolateHistory.of("full"),
    userEvent: "input.indent-list",
    scrollIntoView: true,
  };
}

/** Handle list carets first; retain literal Tab/line dedent for independent ranges. */
export function runListIndent(direction: ListIndentDirection) {
  return (view: EditorView): boolean => {
    const state = view.state,
      action = plan(state, direction);
    if (!action.recognized) return false;
    const listChanges = state.changes(action.changes);
    let ordinary: Transaction | undefined;
    if (action.otherRanges.length) {
      const other = state.update({
        selection: EditorSelection.create(
          action.otherRanges.map((id) => state.selection.ranges[id]!),
        ),
      }).state;
      (direction === "indent" ? insertTab : indentLess)({
        state: other,
        dispatch: (tr) => {
          ordinary = tr;
        },
      });
    }
    const changes = ordinary
      ? listChanges.compose(ordinary.changes.map(listChanges))
      : listChanges;
    if (changes.empty) return true;
    const ranges = state.selection.ranges.map((range, id) => {
      const index = action.otherRanges.indexOf(id);
      return ordinary && index >= 0
        ? ordinary.newSelection.ranges[index]!.map(
            listChanges.map(ordinary.changes),
          )
        : range.map(changes);
    });
    view.dispatch({
      changes,
      selection: EditorSelection.create(ranges, state.selection.mainIndex),
      annotations: isolateHistory.of("full"),
      userEvent: "input.indent-list",
      scrollIntoView: true,
    });
    return true;
  };
}
