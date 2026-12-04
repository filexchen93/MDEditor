import { isolateHistory } from "@codemirror/commands";
import { ensureSyntaxTree } from "@codemirror/language";
import {
  ChangeSet,
  EditorSelection,
  Text,
  countColumn,
  type EditorState,
  type StateEffect,
  type TransactionSpec,
} from "@codemirror/state";
import { lineContentStart } from "./container-prefix.js";
import {
  editingMarkdownProfile,
  protectedMathRanges,
} from "./editing-context.js";
import { readMarkdownFootnotes } from "./footnote-editing.js";
import { recordLiteralSelection } from "./selection-history.js";
import { moveOutlineSections } from "./outline.js";
import { createTableEditTransaction, findTablePosition } from "./table.js";
import { typingStyleState } from "./typing-style.js";
import type { WordDeletionPlan } from "./word-editing.js";

type Tree = NonNullable<ReturnType<typeof ensureSyntaxTree>>;
type Node = Tree["topNode"];
export type BlockMoveDirection = -1 | 1;
export type SectionPlacementSide = "before" | "after";
type SectionDestination = { source: number; side: SectionPlacementSide };
type Unit = { nodes: Node[]; from: number; to: number };
type Move = { first: number; last: number; indices: number[]; gaps: string[] };
type Placement = {
  unit: Unit;
  offset: number;
  map: ChangeSet;
};
function selectionAfterOutlineMove(
  state: EditorState,
  changes: ChangeSet,
  placements: ReadonlyMap<number, Placement>,
): EditorSelection {
  // Two contiguous groups exchange positions. Map each selected fragment
  // from its source segment, including the separator between the groups.
  const [later, earlier] = [...placements.values()] as [Placement, Placement];
  const left = earlier.unit;
  const right = later.unit;
  const segments = [
    { from: 0, to: left.from, shift: 0 },
    { from: left.from, to: left.to, shift: earlier.offset - left.from },
    {
      from: left.to,
      to: right.from,
      shift: later.offset + later.map.newLength - left.to,
    },
    { from: right.from, to: right.to, shift: later.offset - right.from },
    {
      from: right.to,
      to: state.doc.length,
      shift: changes.newLength - changes.length,
    },
  ];
  const ranges: EditorSelection["ranges"][number][] = [];
  let main = 0;
  state.selection.ranges.forEach((range, index) => {
    if (index === state.selection.mainIndex) main = ranges.length;
    if (range.empty) {
      const owner = [earlier, later].find(
        ({ unit }) => range.from >= unit.from && range.from <= unit.to,
      );
      const gap = segments[2]!;
      ranges.push(
        owner
          ? EditorSelection.cursor(
              owner.offset + range.from - owner.unit.from,
              range.assoc,
            )
          : range.from > gap.from && range.from < gap.to
            ? EditorSelection.cursor(range.from + gap.shift, range.assoc)
            : range.map(changes),
      );
      return;
    }
    const backward = range.anchor > range.head;
    for (const { from, to, shift } of segments) {
      const start = Math.max(from, range.from);
      const end = Math.min(to, range.to);
      if (start >= end) continue;
      ranges.push(
        backward
          ? EditorSelection.range(end + shift, start + shift)
          : EditorSelection.range(start + shift, end + shift),
      );
    }
    if (index === state.selection.mainIndex && !backward)
      main = ranges.length - 1;
  });
  return EditorSelection.create(ranges, main);
}

const between = 1,
  before = 2,
  after = 4;

const containers = new Set([
  "Document",
  "Blockquote",
  "OrderedList",
  "BulletList",
]);
const sameNode = (left: Node, right: Node) =>
  left.from === right.from && left.to === right.to && left.type === right.type;

function pathsAt(state: EditorState, tree: Tree, position: number) {
  const line = state.doc.lineAt(position);
  const at = Math.max(position, lineContentStart(state, line, tree));
  for (const side of [1, -1] as const) {
    const paths: { container: Node; node: Node }[] = [];
    for (
      let node: Node | null = tree.resolve(at, side);
      node?.parent;
      node = node.parent
    )
      if (containers.has(node.parent.name) && node.name !== "QuoteMark")
        paths.push({ container: node.parent, node });
    if (paths.length) return paths;
  }
  return [];
}

function atomicBlocks(state: EditorState, tree: Tree) {
  const text = state.doc.toString();
  const math = text.includes("$$")
    ? protectedMathRanges(state, 0, state.doc.length, tree).filter(
        ({ from }) => state.doc.sliceString(from, from + 2) === "$$",
      )
    : [];
  const notes = /\[\^[^\]\s]+\]:/u.test(text)
    ? (readMarkdownFootnotes(state)?.definitions ?? [])
    : [];
  return [
    ...math.map(({ from, to }) => ({ from, to, definition: false })),
    ...notes.map(({ from, to }) => ({ from, to, definition: true })),
  ].sort((a, b) => a.from - b.from);
}

function unitsInContainer(
  state: EditorState,
  container: Node,
  atomic: ReturnType<typeof atomicBlocks>,
): Unit[] {
  const units: Unit[] = [];
  let spanIndex = 0;
  let protectedTo = 0;
  for (let node = container.firstChild; node; node = node.nextSibling) {
    if (node.name === "QuoteMark") continue;
    const from =
      container.name === "Document"
        ? state.doc.lineAt(node.from).from
        : node.from;
    const to = state.doc.lineAt(Math.max(node.from, node.to - 1)).to;
    const previous = units.at(-1);
    if (previous && from < protectedTo) {
      previous.nodes.push(node);
      previous.to = Math.max(previous.to, to);
    } else units.push({ nodes: [node], from, to });
    while (atomic[spanIndex] && atomic[spanIndex]!.from < to) {
      const span = atomic[spanIndex++]!;
      if (
        span.from >= container.from &&
        span.to <= container.to &&
        span.to > from
      )
        protectedTo = Math.max(protectedTo, span.to);
    }
  }
  return units;
}

function* selectionContainers(state: EditorState, tree: Tree) {
  const endpoints = state.selection.ranges.flatMap((range) => [
    pathsAt(state, tree, range.from),
    pathsAt(state, tree, range.empty ? range.to : range.to - 1),
  ]);
  for (const { container } of endpoints[0]!) {
    const owners = endpoints.map(
      (paths) =>
        paths.find((path) => sameNode(path.container, container))?.node,
    );
    if (owners.every((owner): owner is Node => Boolean(owner)))
      yield { container, owners };
  }
}

function isListContainer(container: Node) {
  return container.name === "OrderedList" || container.name === "BulletList";
}

/** Cheap structural feedback. Actual moves still validate the rewritten syntax. */
export function listItemActionsAtSelection(state: EditorState, tree: Tree) {
  for (const { container, owners } of selectionContainers(state, tree)) {
    if (container.name === "Blockquote") {
      // A single inner block moves with its enclosing item, like moveUnits.
      let count = 0;
      for (
        let node = container.firstChild;
        node && count < 2;
        node = node.nextSibling
      )
        if (node.name !== "QuoteMark") count++;
      if (count < 2) continue;
    }
    if (!isListContainer(container)) return undefined;
    let up = false,
      down = false;
    for (let index = 0; index < owners.length; index += 2) {
      const previous = owners[index]!.prevSibling;
      const next = owners[index + 1]!.nextSibling;
      if (previous && (index === 0 || previous.from > owners[index - 1]!.from))
        up = true;
      if (
        next &&
        (index + 2 >= owners.length || next.from < owners[index + 2]!.from)
      )
        down = true;
    }
    return { up, down };
  }
  return undefined;
}

function moveUnits(state: EditorState, tree: Tree) {
  let atomic: ReturnType<typeof atomicBlocks> | undefined;
  for (const { container, owners } of selectionContainers(state, tree)) {
    atomic ??= atomicBlocks(state, tree);
    const units = unitsInContainer(state, container, atomic);
    // A quote containing a single block moves as a quote. A list item stays
    // in its own list, even at the first or last item.
    if (container.name === "Blockquote" && units.length < 2) continue;
    const indices = owners.map((owner) =>
      units.findIndex((unit) =>
        unit.nodes.some((node) => sameNode(node, owner)),
      ),
    );
    if (indices.every((index) => index >= 0))
      return { container, units, indices, atomic };
  }
  return null;
}

function sectionMoveUnits(
  state: EditorState,
  tree: Tree,
  direction: BlockMoveDirection,
  headingSource?: number,
  destination?: SectionDestination,
) {
  const container = tree.topNode;
  const atomic = atomicBlocks(state, tree);
  const blocks = unitsInContainer(state, container, atomic);
  const headings = blocks.flatMap(({ nodes, from }, index) => {
    const level = /^(?:ATXHeading|SetextHeading)([1-6])$/u.exec(
      nodes[0]!.name,
    )?.[1];
    return level ? [{ index, from, level: Number(level) }] : [];
  });
  let current = 0;
  while (
    current < headings.length &&
    headings[current]!.from <= (headingSource ?? state.selection.main.from)
  )
    current++;
  current--;
  const heading = headings[current];
  if (
    !heading ||
    (headingSource !== undefined &&
      blocks[heading.index]!.nodes[0]!.from !== headingSource)
  )
    return null;
  const adjacent = (from: number, step: BlockMoveDirection) => {
    for (
      let index = from + step;
      index >= 0 && index < headings.length;
      index += step
    )
      if (headings[index]!.level <= heading.level) return index;
    return -1;
  };
  const next = adjacent(current, 1);
  const boundary = headings[next]?.from ?? state.doc.length;
  if (
    headingSource === undefined &&
    state.selection.ranges.some(
      ({ from, to, empty }) =>
        from < heading.from ||
        to > boundary ||
        (empty && from === boundary && next !== -1),
    )
  )
    return null;

  let sibling = direction === -1 ? adjacent(current, -1) : next;
  if (destination) {
    while (headings[sibling]?.level === heading.level) {
      const from = blocks[headings[sibling]!.index]!.nodes[0]!.from;
      if (from === destination.source) break;
      sibling = adjacent(sibling, direction);
    }
  }
  if (headings[sibling]?.level !== heading.level) return null;
  const startHeading =
    direction === 1
      ? current
      : destination?.side === "after"
        ? adjacent(sibling, 1)
        : sibling;
  const middleHeading = direction === 1 ? next : current;
  const endHeading =
    direction === -1
      ? next
      : destination?.side === "before"
        ? sibling
        : adjacent(sibling, 1);
  if (startHeading === middleHeading || middleHeading === endHeading)
    return null;

  // Rotate the moved section against one contiguous group of siblings. Each
  // group retains its interior text, selections, and outline fold positions.
  const start = headings[startHeading]!.index;
  const middle = headings[middleHeading]!.index;
  const end = headings[endHeading]?.index ?? blocks.length;
  const merge = (from: number, to: number): Unit => ({
    nodes: blocks.slice(from, to).flatMap(({ nodes }) => nodes),
    from: blocks[from]!.from,
    to: blocks[to - 1]!.to,
  });
  const units = [
    ...blocks.slice(0, start),
    merge(start, middle),
    merge(middle, end),
    ...blocks.slice(end),
  ];
  const indices = state.selection.ranges.flatMap(() =>
    direction === -1 ? [start + 1, start + 1] : [start, start],
  );
  return { container, units, indices, atomic };
}

function makeMoves(
  state: EditorState,
  units: readonly Unit[],
  indices: readonly number[],
  direction: BlockMoveDirection,
  protectedFirst: boolean,
) {
  const selected = new Set<number>();
  for (let lane = 0; lane < indices.length; lane += 2)
    for (let index = indices[lane]!; index <= indices[lane + 1]!; index++)
      selected.add(index);
  const moves: Move[] = [];
  for (let start = 0; start < units.length; start++) {
    if (!selected.has(start)) continue;
    let end = start;
    while (selected.has(end + 1)) end++;
    const neighbor = direction === -1 ? start - 1 : end + 1;
    const first = Math.min(start, neighbor),
      last = Math.max(end, neighbor);
    if (
      units[neighbor] &&
      !(first === 0 && protectedFirst) &&
      !units
        .slice(first, last + 1)
        .some(({ nodes }) => nodes.some((node) => node.name === "FrontMatter"))
    ) {
      const order = Array.from(
        { length: end - start + 1 },
        (_, offset) => start + offset,
      );
      if (direction === -1) order.push(neighbor);
      else order.unshift(neighbor);
      const gaps = units
        .slice(first, last)
        .map((unit, offset) =>
          state.doc.sliceString(unit.to, units[first + offset + 1]!.from),
        );
      if (direction === -1) gaps.push(gaps.shift()!);
      else gaps.unshift(gaps.pop()!);
      moves.push({ first, last, indices: order, gaps });
    }
    start = end;
  }
  return moves;
}

function quotePrefixLength(text: string, count: number): number | null {
  let index = 0;
  for (let depth = 0; depth < count; depth++) {
    const mark = /^[ \t]*>[ \t]?/u.exec(text.slice(index));
    if (!mark) return null;
    index += mark[0].length;
  }
  return index;
}

function itemText(state: EditorState, unit: Unit, slot: Unit) {
  const raw = state.doc.sliceString(unit.from, unit.to);
  const node = unit.nodes[0]!;
  const source = node.getChild("ListMark");
  const destination = slot.nodes[0]!.getChild("ListMark");
  const ordered = node.parent?.name === "OrderedList";
  if (!ordered || !source || !destination)
    return { text: raw, map: ChangeSet.of([], raw.length) };

  const mark = state.doc.sliceString(source.from, source.to);
  const next = state.doc.sliceString(destination.from, destination.to);
  if (mark === next) return { text: raw, map: ChangeSet.of([], raw.length) };
  const edits = [
    { from: source.from - unit.from, to: source.to - unit.from, insert: next },
  ];
  const delta = next.length - mark.length;
  if (delta !== 0) {
    const first = state.doc.lineAt(source.from);
    const last = state.doc.lineAt(unit.to);
    let quotes = 0;
    for (let ancestor = node.parent; ancestor; ancestor = ancestor.parent)
      if (ancestor.name === "Blockquote") quotes++;
    const outer = quotePrefixLength(first.text, quotes) ?? 0;
    const afterMark = state.doc.sliceString(source.to, first.to);
    const gap = /^[ \t]*/u.exec(afterMark)![0];
    const bodyColumn = countColumn(
      first.text.slice(0, source.to - first.from) + gap,
      4,
    );
    for (let number = first.number + 1; number <= last.number; number++) {
      const line = state.doc.line(number);
      const prefix = quotePrefixLength(line.text, quotes);
      if (prefix === null) continue;
      const indent = /^[ \t]*/u.exec(line.text.slice(prefix))![0];
      const begin = countColumn(line.text.slice(0, prefix), 4);
      const end = countColumn(line.text.slice(0, prefix + indent.length), 4);
      if (end - begin < bodyColumn - countColumn(first.text.slice(0, outer), 4))
        continue;
      edits.push({
        from: line.from + prefix - unit.from,
        to: line.from + prefix + indent.length - unit.from,
        insert: " ".repeat(end - begin + delta),
      });
    }
  }
  const map = ChangeSet.of(edits, raw.length);
  return { text: map.apply(Text.of(raw.split("\n"))).toString(), map };
}

function ancestry(node: Node): string {
  const names: string[] = [];
  for (let parent = node.parent; parent; parent = parent.parent)
    names.push(parent.name);
  return names.join("/");
}

function sameSyntax(left: Node, right: Node): boolean {
  const first = left.cursor();
  const second = right.cursor();
  let depth = 0;
  for (;;) {
    if (first.name !== second.name) return false;
    const child = first.firstChild();
    if (second.firstChild() !== child) return false;
    if (child) {
      depth++;
      continue;
    }
    while (depth > 0) {
      const sibling = first.nextSibling();
      if (second.nextSibling() !== sibling) return false;
      if (sibling) break;
      first.parent();
      second.parent();
      depth--;
    }
    if (depth === 0) return true;
  }
}

function matchesBlockAt(
  tree: Tree,
  original: Node,
  from: number,
  to: number,
): boolean {
  for (
    let node: Node | null = tree.resolve(from, 1);
    node;
    node = node.parent
  ) {
    if (node.name === original.name && node.from === from && node.to === to)
      return (
        ancestry(node) === ancestry(original) && sameSyntax(node, original)
      );
  }
  return false;
}

function draftMove(
  state: EditorState,
  scope: NonNullable<ReturnType<typeof moveUnits>>,
  moves: readonly Move[],
  direction: BlockMoveDirection,
  repair: number,
  section: boolean,
  outline: boolean,
) {
  const { units, indices } = scope;
  const placements = new Map<number, Placement>();
  let shift = 0;
  const changes = state.changes(
    moves.map((move, moveIndex) => {
      const from = units[move.first]!.from,
        to = units[move.last]!.to;
      let insert =
        repair & before &&
        singleSeparator(state, units, move.first - 1, move.first)
          ? "\n"
          : "";
      move.indices.forEach((index, offset) => {
        const unit = units[index]!;
        const { text, map } = itemText(
          state,
          unit,
          units[move.first + offset]!,
        );
        placements.set(index, {
          unit,
          offset: from + shift + insert.length,
          map,
        });
        insert += text;
        const gap = move.gaps[offset];
        if (gap !== undefined) {
          const boundary =
            direction === -1 ? offset === move.gaps.length - 1 : offset === 0;
          insert += repair & between && boundary && gap === "\n" ? "\n\n" : gap;
        }
      });
      const nextStartsHere = moves[moveIndex + 1]?.first === move.last + 1;
      if (
        repair & after &&
        (!(repair & before) || !nextStartsHere) &&
        singleSeparator(state, units, move.last, move.last + 1)
      )
        insert += "\n";
      shift += insert.length - (to - from);
      return { from, to, insert: Text.of(insert.split("\n")) };
    }),
  );
  const changedText = section && !outline ? changes.apply(state.doc) : null;
  const position = (at: number, index: number) => {
    const placed = placements.get(index);
    if (!placed) return changes.mapPos(at);
    const { offset, unit, map } = placed;
    const start =
      offset + map.mapPos(Math.max(0, Math.min(at - unit.from, map.length)), 1);
    const end = Math.min(changes.newLength, start + Math.max(0, at - unit.to));
    if (changedText && end > start) {
      const gap = /^[ \t\n]*/u.exec(changedText.sliceString(start, end))![0];
      return start + gap.length;
    }
    return end;
  };
  const selection = outline
    ? selectionAfterOutlineMove(state, changes, placements)
    : EditorSelection.create(
        state.selection.ranges.map((range, index) => {
          const from = position(range.from, indices[index * 2]!);
          const to = position(range.to, indices[index * 2 + 1]!);
          return range.anchor > range.head
            ? EditorSelection.range(to, from)
            : EditorSelection.range(from, to);
        }),
        state.selection.mainIndex,
      );
  const effects: StateEffect<unknown>[] = [recordLiteralSelection.of()];
  if (section) {
    const move = moves[0]!;
    const from = units[move.first]!.from;
    effects.push(
      moveOutlineSections.of({
        from,
        to: units[move.last]!.to,
        sections: [...placements.values()].map(({ unit, offset }) => ({
          from: unit.from - from,
          to: unit.to - from,
          destination: offset - from,
        })),
      }),
    );
  }
  const transaction: TransactionSpec = {
    changes,
    selection,
    effects,
    annotations: isolateHistory.of("full"),
    scrollIntoView: !outline,
    userEvent: section ? "move.section" : "move.block",
  };
  const candidate = state.update({ ...transaction, filter: false }).state;
  const matches = (tree: Tree) =>
    [...placements.values()].every(({ unit, offset, map }) =>
      unit.nodes.every((before) => {
        const from = offset + map.mapPos(before.from - unit.from, -1);
        const to = offset + map.mapPos(before.to - unit.from, 1);
        return matchesBlockAt(tree, before, from, to);
      }),
    );
  return { candidate, matches, transaction };
}

function singleSeparator(
  state: EditorState,
  units: readonly Unit[],
  left: number,
  right: number,
) {
  return Boolean(
    units[left] &&
    units[right] &&
    state.doc.sliceString(units[left].to, units[right].from) === "\n",
  );
}

function verifyMoves(
  state: EditorState,
  scope: NonNullable<ReturnType<typeof moveUnits>>,
  moves: readonly Move[],
  direction: BlockMoveDirection,
  section: boolean,
  outline: boolean,
) {
  let possible = 0;
  if (scope.container.name === "Document") {
    for (const move of moves) {
      if (move.gaps[direction === -1 ? move.gaps.length - 1 : 0] === "\n")
        possible |= between;
      if (singleSeparator(state, scope.units, move.first - 1, move.first))
        possible |= before;
      if (singleSeparator(state, scope.units, move.last, move.last + 1))
        possible |= after;
    }
  }
  // Try the exact permutation first, then the smallest separator repair.
  const alternatives = [
    0,
    between,
    before,
    after,
    between | before,
    between | after,
    before | after,
    between | before | after,
  ].filter((repair) => (repair & possible) === repair);
  let current = 0;
  let draft: ReturnType<typeof draftMove> | undefined;
  return (): WordDeletionPlan => {
    while (current < alternatives.length) {
      draft ??= draftMove(
        state,
        scope,
        moves,
        direction,
        alternatives[current]!,
        section,
        outline,
      );
      const tree = ensureSyntaxTree(
        draft.candidate,
        draft.candidate.doc.length,
        25,
      );
      if (!tree) return { status: "pending" };
      if (draft.matches(tree))
        return {
          status: "ready",
          semantic: false,
          transaction: draft.transaction,
        };
      draft = undefined;
      current++;
    }
    return { status: "none" };
  };
}

const pending = new WeakMap<EditorState, Map<string, () => WordDeletionPlan>>();

function hasAlertHeader(state: EditorState, container: Node): boolean {
  return (
    state.facet(editingMarkdownProfile).features.alerts &&
    container.name === "Blockquote" &&
    /^>[ \t]*\[!(?:NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*$/iu.test(
      state.doc.sliceString(
        container.from,
        state.doc.lineAt(container.from).to,
      ),
    )
  );
}

export function prepareBlockMove(
  state: EditorState,
  direction: BlockMoveDirection,
  listOnly = false,
): WordDeletionPlan {
  return prepareMove(state, direction, false, undefined, listOnly);
}

export function prepareSectionMove(
  state: EditorState,
  direction: BlockMoveDirection,
  headingSource?: number,
): WordDeletionPlan {
  return prepareMove(state, direction, true, headingSource);
}

export function prepareSectionPlacement(
  state: EditorState,
  headingSource: number,
  targetSource: number,
  side: SectionPlacementSide,
): WordDeletionPlan {
  if (headingSource === targetSource) return { status: "none" };
  return prepareMove(
    state,
    targetSource < headingSource ? -1 : 1,
    true,
    headingSource,
    false,
    { source: targetSource, side },
  );
}

function prepareMove(
  state: EditorState,
  direction: BlockMoveDirection,
  section: boolean,
  headingSource?: number,
  listOnly = false,
  destination?: SectionDestination,
): WordDeletionPlan {
  const typing = state.field(typingStyleState, false);
  if (state.readOnly || typing?.composing || typing?.ending)
    return { status: "none" };
  const key = section
    ? `section:${direction}:${headingSource ?? ""}:${destination?.source ?? ""}:${destination?.side ?? ""}`
    : `${listOnly ? "list" : "block"}:${direction}`;
  const byDirection =
    pending.get(state) ?? new Map<string, () => WordDeletionPlan>();
  const continuing = byDirection.get(key);
  if (continuing) {
    const plan = continuing();
    if (plan.status !== "pending") byDirection.delete(key);
    return plan;
  }
  const tree = ensureSyntaxTree(state, state.doc.length, 25);
  if (!tree) return { status: "pending" };

  const main = state.selection.main;
  if (
    !section &&
    !listOnly &&
    state.selection.ranges.length === 1 &&
    state.doc.lineAt(main.from).number === state.doc.lineAt(main.to).number
  ) {
    const table = findTablePosition(state);
    if (table) {
      const transaction = createTableEditTransaction(
        state,
        direction === -1 ? "moveRowUp" : "moveRowDown",
      );
      return transaction
        ? {
            status: "ready",
            semantic: false,
            transaction: {
              ...transaction,
              annotations: isolateHistory.of("full"),
              effects: recordLiteralSelection.of(),
            },
          }
        : { status: "none" };
    }
  }

  const scope = section
    ? sectionMoveUnits(state, tree, direction, headingSource, destination)
    : moveUnits(state, tree);
  if (!scope || (listOnly && !isListContainer(scope.container)))
    return { status: "none" };
  const protectedFirst = hasAlertHeader(state, scope.container);
  const moves = makeMoves(
    state,
    scope.units,
    scope.indices,
    direction,
    protectedFirst,
  );
  if (!moves.length) return { status: "none" };
  const verify = verifyMoves(
    state,
    scope,
    moves,
    direction,
    section,
    headingSource !== undefined,
  );
  const plan = verify();
  if (plan.status === "pending") {
    byDirection.set(key, verify);
    pending.set(state, byDirection);
  }
  return plan;
}

const pendingDuplicates = new WeakMap<EditorState, () => WordDeletionPlan>();
const pendingListDuplicates = new WeakMap<
  EditorState,
  () => WordDeletionPlan
>();

function containsNamedBlock(tree: Tree, from: number, to: number): boolean {
  let found = false;
  tree.iterate({
    from,
    to,
    enter(node) {
      if (
        node.from < to &&
        from < node.to &&
        (node.name === "FrontMatter" || node.name === "LinkReference")
      )
        found = true;
      return !found;
    },
  });
  return found;
}

/** Duplicate sibling source blocks while checking that the insertion cannot
 * absorb a neighbour, change its container, or shadow a named definition. */
export function prepareBlockDuplicate(
  state: EditorState,
  listOnly = false,
): WordDeletionPlan {
  const typing = state.field(typingStyleState, false);
  if (state.readOnly || typing?.composing || typing?.ending)
    return { status: "none" };
  const pending = listOnly ? pendingListDuplicates : pendingDuplicates;
  const continuing = pending.get(state);
  if (continuing) {
    const plan = continuing();
    if (plan.status !== "pending") pending.delete(state);
    return plan;
  }
  const tree = ensureSyntaxTree(state, state.doc.length, 25);
  if (!tree) return { status: "pending" };

  const main = state.selection.main;
  if (
    !listOnly &&
    state.selection.ranges.length === 1 &&
    state.doc.lineAt(main.from).number === state.doc.lineAt(main.to).number
  ) {
    const row = createTableEditTransaction(state, "duplicateRow");
    if (row) return { status: "ready", transaction: row, semantic: false };
    if (findTablePosition(state)) return { status: "none" };
  }

  const scope = moveUnits(state, tree);
  if (!scope || (listOnly && !isListContainer(scope.container)))
    return { status: "none" };
  const { container, units, indices, atomic } = scope;
  const runs: { first: number; last: number }[] = [];
  for (let lane = 0; lane < indices.length; lane += 2) {
    const first = indices[lane]!;
    const last = indices[lane + 1]!;
    const previous = runs.at(-1);
    if (previous && first <= previous.last + 1)
      previous.last = Math.max(previous.last, last);
    else runs.push({ first, last });
  }
  const protectedFirst = hasAlertHeader(state, container);
  const placements = new Map<number, number>();
  const neighbours = new Set<number>();
  const insertions = [];
  let shift = 0;
  for (const { first, last } of runs) {
    const from = units[first]!.from;
    const to = units[last]!.to;
    if (
      (first === 0 && protectedFirst) ||
      atomic.some(
        (span) => span.definition && span.from < to && from < span.to,
      ) ||
      containsNamedBlock(tree, from, to)
    )
      return { status: "none" };
    const prefix = state.doc.sliceString(state.doc.lineAt(from).from, from);
    const separator =
      container.name === "Document"
        ? "\n\n"
        : container.name === "Blockquote"
          ? `\n${prefix.trimEnd()}\n${prefix}`
          : `\n${prefix}`;
    const insert = separator + state.doc.sliceString(from, to);
    for (let index = first; index <= last; index++)
      placements.set(
        index,
        to + shift + separator.length + units[index]!.from - from,
      );
    for (
      let index = Math.max(0, first - 1);
      index <= Math.min(units.length - 1, last + 1);
      index++
    )
      neighbours.add(index);
    insertions.push({ from: to, insert: Text.of(insert.split("\n")) });
    shift += insert.length;
  }
  const changes = state.changes(insertions);
  const selection = EditorSelection.create(
    state.selection.ranges.map((range, lane) => {
      const first = indices[lane * 2]!;
      const last = indices[lane * 2 + 1]!;
      const from =
        placements.get(first)! +
        Math.max(
          0,
          Math.min(range.from, units[first]!.to) - units[first]!.from,
        );
      const to = range.empty
        ? from
        : placements.get(last)! +
          Math.min(range.to, units[last]!.to) -
          units[last]!.from;
      return EditorSelection.range(
        range.anchor > range.head ? to : from,
        range.anchor > range.head ? from : to,
      );
    }),
    state.selection.mainIndex,
  );
  const transaction: TransactionSpec = {
    changes,
    selection,
    effects: recordLiteralSelection.of(),
    annotations: isolateHistory.of("full"),
    scrollIntoView: true,
    userEvent: "input.duplicateBlock",
  };
  const candidate = state.update({ ...transaction, filter: false }).state;
  const verify = (): WordDeletionPlan => {
    const parsed = ensureSyntaxTree(candidate, candidate.doc.length, 25);
    if (!parsed) return { status: "pending" };
    for (const index of neighbours) {
      const unit = units[index]!;
      const copy = placements.get(index);
      for (const node of unit.nodes) {
        if (
          !matchesBlockAt(
            parsed,
            node,
            changes.mapPos(node.from, 1),
            changes.mapPos(node.to, -1),
          ) ||
          (copy !== undefined &&
            !matchesBlockAt(
              parsed,
              node,
              copy + node.from - unit.from,
              copy + node.to - unit.from,
            ))
        )
          return { status: "none" };
      }
    }
    return { status: "ready", transaction, semantic: false };
  };
  const plan = verify();
  if (plan.status === "pending") pending.set(state, verify);
  return plan;
}
