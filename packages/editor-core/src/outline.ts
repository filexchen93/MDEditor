import type { OutlineItem } from "./source-editor.js";
import { invertedEffects } from "@codemirror/commands";
import {
  RangeSet,
  RangeValue,
  StateEffect,
  type Range,
  type Text,
  type Transaction,
} from "@codemirror/state";

export interface OutlineSourceItem extends OutlineItem {
  readonly sourceFrom: number;
  readonly sourceTo: number;
}

class OutlineFold extends RangeValue {
  override readonly startSide = 1;
  override readonly endSide = -1;
}

const outlineFold = new OutlineFold();
export const emptyOutlineFolds = RangeSet.of<RangeValue>([]);

interface OutlineSectionMove {
  readonly from: number;
  readonly to: number;
  // Source and destination offsets are relative to the replaced interval.
  readonly sections: readonly {
    readonly from: number;
    readonly to: number;
    readonly destination: number;
  }[];
}

export const moveOutlineSections = StateEffect.define<OutlineSectionMove>({
  map(move, changes) {
    let intersects = false;
    if (changes.touchesRange(move.from, move.to))
      changes.iterChangedRanges((from, to) => {
        if (from < move.to && to > move.from) intersects = true;
      });
    if (intersects) return undefined;
    return {
      ...move,
      from: changes.mapPos(move.from, 1),
      to: changes.mapPos(move.to, -1),
    };
  },
});

function sectionMoveIn(transaction: Transaction) {
  const effect = transaction.effects.find((value) =>
    value.is(moveOutlineSections),
  );
  if (!effect?.is(moveOutlineSections)) return null;
  const move = effect.value;
  let insertedFrom = -1;
  let insertedTo = 0;
  transaction.changes.iterChangedRanges(
    (from, to, destinationFrom, destinationTo) => {
      if (move.from !== from || move.to !== to) return;
      if (
        move.sections.every(
          ({ from, to, destination }) =>
            from >= 0 &&
            to <= move.to - move.from &&
            destination >= 0 &&
            destination + to - from <= destinationTo - destinationFrom,
        )
      ) {
        insertedFrom = destinationFrom;
        insertedTo = destinationTo;
      }
    },
  );
  return insertedFrom < 0 ? null : { move, insertedFrom, insertedTo };
}

export const outlineSectionMoveHistory = invertedEffects.of((transaction) => {
  const change = sectionMoveIn(transaction);
  return change
    ? [
        moveOutlineSections.of({
          from: change.insertedFrom,
          to: change.insertedTo,
          sections: change.move.sections.map(({ from, to, destination }) => ({
            from: destination,
            to: destination + to - from,
            destination: from,
          })),
        }),
      ]
    : [];
});

export function mapOutlineFolds(
  folds: RangeSet<RangeValue>,
  transaction: Transaction,
): RangeSet<RangeValue> {
  if (folds.size === 0) return folds;
  const change = sectionMoveIn(transaction);
  if (!change) return folds.map(transaction.changes);
  const { move, insertedFrom } = change;
  const relocated: Range<RangeValue>[] = [];
  const retained = folds.update({
    filterFrom: move.from,
    filterTo: move.to,
    filter(from, to, value) {
      const localFrom = from - move.from;
      const localTo = to - move.from;
      const section = move.sections.find(
        ({ from, to }) => localFrom >= from && localTo <= to,
      );
      if (!section) return true;
      const shift = insertedFrom + section.destination - section.from;
      relocated.push(value.range(localFrom + shift, localTo + shift));
      return false;
    },
  });
  return retained
    .map(transaction.changes)
    .update({ add: relocated, sort: true });
}

export function outlineFoldsFor(
  items: readonly OutlineSourceItem[],
  collapsed: ReadonlySet<number>,
): RangeSet<RangeValue> {
  if (collapsed.size === 0) return emptyOutlineFolds;
  return RangeSet.of(
    items.flatMap((item) =>
      collapsed.has(item.from)
        ? [outlineFold.range(item.sourceFrom, item.sourceTo)]
        : [],
    ),
  );
}

export function resolveOutlineFolds(
  items: readonly OutlineSourceItem[],
  folds: RangeSet<RangeValue>,
): ReadonlySet<number> {
  const collapsed = new Set<number>();
  const fold = folds.iter();
  let index = 0;
  // Follow the first surviving character of each old heading through edits.
  // A removed or rewritten heading cannot fold its new neighbor by offset.
  while (fold.value !== null && index < items.length) {
    const item = items[index]!;
    if (item.sourceTo <= fold.from) index++;
    else {
      if (item.sourceFrom <= fold.from) collapsed.add(item.from);
      fold.next();
    }
  }
  return collapsed;
}

export interface OutlineViewItem extends OutlineItem {
  readonly hasChildren: boolean;
}

export interface OutlineSectionMoves {
  readonly up: boolean;
  readonly down: boolean;
}

export interface OutlineSectionTarget {
  readonly from: number;
  readonly text: string;
  readonly line: number;
  readonly before: boolean;
  readonly after: boolean;
}

export function outlineSectionTargets(
  items: readonly OutlineItem[],
  doc: Text,
  from: number,
): readonly OutlineSectionTarget[] {
  const headings = items.filter((item) => item.documentHeading);
  const index = headings.findIndex((item) => item.from === from);
  const origin = headings[index];
  if (!origin) return [];
  let first = index;
  let last = index;
  while (first > 0 && headings[first - 1]!.level >= origin.level) first--;
  while (
    last + 1 < headings.length &&
    headings[last + 1]!.level >= origin.level
  )
    last++;
  const siblings = headings
    .slice(first, last + 1)
    .filter(({ level }) => level === origin.level);
  const source = siblings.indexOf(origin);
  return siblings.flatMap((item, i) =>
    i === source
      ? []
      : [
          {
            from: item.from,
            text: item.text,
            line: doc.lineAt(item.from).number,
            before: i !== source + 1,
            after: i !== source - 1,
          },
        ],
  );
}

export function deriveOutlineSectionMoves(
  items: readonly OutlineItem[],
): ReadonlyMap<number, OutlineSectionMoves> {
  const moves = new Map<number, OutlineSectionMoves>();
  const headings: OutlineItem[] = [];
  for (const item of items) {
    if (!item.documentHeading) continue;
    while ((headings.at(-1)?.level ?? 0) > item.level) headings.pop();
    const previous = headings.at(-1);
    if (previous?.level === item.level) {
      moves.set(previous.from, {
        up: moves.get(previous.from)?.up ?? false,
        down: true,
      });
      moves.set(item.from, { up: true, down: false });
      headings.pop();
    }
    headings.push(item);
  }
  return moves;
}

export function outlineItemAt(
  items: readonly OutlineItem[],
  doc: Text,
  position: number,
): OutlineItem | null {
  let from = 0;
  let to = items.length;
  while (from < to) {
    const middle = (from + to) >>> 1;
    const headingStart = doc.lineAt(items[middle]!.from).from;
    if (headingStart <= position) from = middle + 1;
    else to = middle;
  }
  return items[from - 1] ?? null;
}

export function outlineSectionRange(
  items: readonly OutlineSourceItem[],
  doc: Text,
  position: number,
  exactHeading = false,
): { readonly from: number; readonly to: number } | null {
  let index = exactHeading
    ? items.findIndex(({ from }) => from === position)
    : items.findIndex(
        ({ sourceFrom }) => doc.lineAt(sourceFrom).from > position,
      );
  if (!exactHeading) {
    index = index < 0 ? items.length - 1 : index - 1;
    while (index >= 0 && !items[index]?.documentHeading) index--;
  }
  const heading = items[index];
  if (!heading?.documentHeading) return null;
  const next = items.find(
    (item, at) =>
      at > index && item.documentHeading && item.level <= heading.level,
  );
  return {
    from: doc.lineAt(heading.sourceFrom).from,
    to: next ? doc.lineAt(next.sourceFrom).from : doc.length,
  };
}

export function adjacentOutlineItem(
  items: readonly OutlineSourceItem[],
  doc: Text,
  position: number,
  direction: -1 | 1,
): OutlineSourceItem | null {
  let from = 0;
  let to = items.length;
  while (from < to) {
    const middle = (from + to) >>> 1;
    const item = items[middle]!;
    const before =
      direction === -1
        ? doc.lineAt(item.sourceTo).to < position
        : doc.lineAt(item.sourceFrom).from <= position;
    if (before) from = middle + 1;
    else to = middle;
  }
  return items[direction === -1 ? from - 1 : from] ?? null;
}

export function expandOutlineAncestors(
  items: readonly OutlineItem[],
  target: OutlineItem,
  collapsed: ReadonlySet<number>,
): ReadonlySet<number> {
  const index = items.indexOf(target);
  let level = target.level;
  let expanded: Set<number> | undefined;
  for (let at = index - 1; at >= 0 && level > 1; at--) {
    const item = items[at]!;
    if (item.level >= level) continue;
    level = item.level;
    if (collapsed.has(item.from))
      (expanded ??= new Set(collapsed)).delete(item.from);
  }
  return expanded ?? collapsed;
}

function includesQuery(item: OutlineItem, normalizedQuery: string): boolean {
  return item.text.toLocaleLowerCase().includes(normalizedQuery);
}

/**
 * Adds hierarchy metadata and applies disposable outline UI state.
 * Filtering deliberately reveals matches inside collapsed branches.
 */
export function deriveOutlineView(
  items: readonly OutlineItem[],
  query = "",
  collapsedItems: ReadonlySet<number> = new Set<number>(),
): readonly OutlineViewItem[] {
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const result: OutlineViewItem[] = [];
  let hiddenBelowLevel: number | null = null;

  for (let index = 0; index < items.length; index += 1) {
    const item = items[index]!;
    const hasChildren = (items[index + 1]?.level ?? 0) > item.level;

    if (normalizedQuery !== "") {
      if (includesQuery(item, normalizedQuery)) {
        result.push({ ...item, hasChildren });
      }
      continue;
    }

    if (hiddenBelowLevel !== null) {
      if (item.level > hiddenBelowLevel) continue;
      hiddenBelowLevel = null;
    }

    result.push({ ...item, hasChildren });
    if (hasChildren && collapsedItems.has(item.from)) {
      hiddenBelowLevel = item.level;
    }
  }

  return result;
}
