import { isolateHistory } from "@codemirror/commands";
import { ensureSyntaxTree } from "@codemirror/language";
import {
  EditorSelection,
  StateEffect,
  Text,
  type EditorState,
  type TransactionSpec,
} from "@codemirror/state";
import { readTableSource, parseTableRow } from "./table.js";
import { inlineStyleBoundary, inlineTableCell } from "./inline-formatting.js";
import { caretStyleFlags, setTypingStyles } from "./typing-style.js";
import type { SelectionCaret } from "./selection-caret.js";

type Node = NonNullable<ReturnType<typeof ensureSyntaxTree>>["topNode"];
type Kind = "delete" | "paragraph" | "line";
interface Cell {
  table: Node;
  from: number;
  to: number;
  text: string;
  spans: { id: number; from: number; to: number }[];
}
export interface MappedSelectionEdit {
  readonly transaction: TransactionSpec;
  readonly parked: readonly number[];
}

/** Edit cell text as inline prose while retaining the table's source skeleton. */
export function createTableSelectionEdit(
  state: EditorState,
  kind: Kind,
  boundaryCaret: SelectionCaret,
  balance: (
    state: EditorState,
    kind: Kind,
    boundary: SelectionCaret,
    parked: readonly number[],
  ) => MappedSelectionEdit | null,
  split: (
    state: EditorState,
    only: ReadonlySet<number>,
  ) => TransactionSpec | null,
  parked: readonly number[] = [],
): MappedSelectionEdit | null {
  if (
    state.readOnly ||
    (kind === "delete" && state.selection.ranges.some((range) => range.empty))
  )
    return null;
  const tree = ensureSyntaxTree(state, state.selection.ranges.at(-1)!.to, 50);
  if (!tree) return null;
  const tableAt = (at: number, bias: -1 | 1) => {
    let node = tree.resolve(at, bias);
    while (node.parent && node.name !== "Table") node = node.parent;
    return node.name === "Table" ? node : null;
  };
  const cells = new Map<number, Cell>();
  const ordinary: number[] = [];
  const tableIds: number[] = [];
  for (const [id, range] of state.selection.ranges.entries()) {
    const table = tableAt(range.from, 1);
    if (!table && !tableAt(range.to, -1)) {
      ordinary.push(id);
      continue;
    }
    if (!table || tableAt(range.to, -1)?.from !== table.from) return null;
    tableIds.push(id);
    const transport = readTableSource(state, table.from, table.to);
    if (!transport) return null;
    const { model } = transport;
    const first = state.doc.lineAt(table.from).number;
    let start = false,
      end = false;
    for (
      let number = state.doc.lineAt(range.from).number;
      number <= state.doc.lineAt(range.to).number;
      number++
    ) {
      if (number === first + 1) continue;
      const line = state.doc.line(number);
      const body = transport.lines[number - first]!.body;
      for (const value of parseTableRow(
        state.doc.sliceString(body, line.to),
      ).slice(0, model.header.length)) {
        const from = body + value.from,
          to = body + value.to;
        start ||= range.from >= from && range.from <= to;
        end ||= range.to >= from && range.to <= to;
        const a = Math.max(from, range.from),
          b = Math.min(to, range.to);
        if (
          a >= b &&
          !(from === to && range.from === from) &&
          !(range.empty && range.head >= from && range.head <= to)
        )
          continue;
        const cell = cells.get(from) ?? {
          table,
          from,
          to,
          text: value.text,
          spans: [],
        };
        cell.spans.push({ id, from: a - from, to: b - from });
        cells.set(from, cell);
      }
    }
    if (!start || !end) return null;
  }
  if (!cells.size) return null;
  const parkedPoints = [
    ...ordinary.flatMap((id) => [
      state.selection.ranges[id]!.anchor,
      state.selection.ranges[id]!.head,
    ]),
    ...parked,
  ];
  const parkedPositions = new Map<number, { from: number; offset: number }>();
  const edits: { from: number; to: number; insert: string }[] = [];
  const positions = new Map<number, { from: number; offset: number }>();
  for (const cell of cells.values()) {
    const cellParked = parkedPoints.flatMap((at, id) =>
      at >= cell.from && at <= cell.to ? [{ at, id }] : [],
    );
    const starts = cell.spans.map(
      (span) =>
        state.selection.ranges[span.id]!.from >= cell.from &&
        state.selection.ranges[span.id]!.from <= cell.to,
    );
    let source = "",
      offsets = cell.spans.map(() => 0);
    let parkedOffsets = cellParked.map(() => 0);
    const full =
      cell.spans.length === 1 &&
      cell.spans[0]!.from === 0 &&
      cell.spans[0]!.to === cell.text.length;
    if (!full) {
      // Isolate one inline paragraph but keep the real document's definitions.
      // This scratch replacement is never dispatched to the editor.
      const from = cell.table.from + 4,
        to = from + cell.text.length;
      const scratch = state.update({
        effects: StateEffect.appendConfig.of(inlineTableCell.of(true)),
        changes: {
          from: cell.table.from,
          to: cell.table.to,
          insert: Text.of(["", "", "x " + cell.text, "", ""]),
        },
        selection: EditorSelection.create(
          cell.spans.map((span) =>
            EditorSelection.range(from + span.from, from + span.to),
          ),
        ),
        filter: false,
      }).state;
      const selectedIds = scratch.selection.ranges.flatMap((range, id) =>
        range.empty ? [] : [id],
      );
      const caretIds = scratch.selection.ranges.flatMap((range, id) =>
        range.empty ? [id] : [],
      );
      let current = scratch,
        changes = scratch.changes([]);
      let heads = scratch.selection.ranges.map((range) => range.from);
      let parking: readonly number[] = cellParked.map(
        ({ at }) => from + at - cell.from,
      );
      if (selectedIds.length) {
        const selectedState = scratch.update({
          selection: EditorSelection.create(
            selectedIds.map((id) => scratch.selection.ranges[id]!),
          ),
          filter: false,
        }).state;
        const built = balance(selectedState, "delete", boundaryCaret, [
          ...caretIds.map((id) => heads[id]!),
          ...parking,
        ]);
        if (!built) return null;
        const removed = selectedState.update({
          ...built.transaction,
          filter: false,
        });
        current = removed.state;
        changes = removed.changes;
        heads = heads.map((_at, id) =>
          selectedIds.includes(id)
            ? removed.newSelection.ranges[selectedIds.indexOf(id)]!.head
            : built.parked[caretIds.indexOf(id)]!,
        );
        parking = built.parked.slice(caretIds.length);
      }
      if (kind !== "delete" && starts.some(Boolean)) {
        const locations = [...new Set([...heads, ...parking])].sort(
          (a, b) => a - b,
        );
        const caretState = current.update({
          selection: EditorSelection.create(
            locations.map((at) => EditorSelection.cursor(at)),
          ),
          filter: false,
        }).state;
        const spec = split(
          caretState,
          new Set(
            starts.flatMap((value, id) =>
              value ? [locations.indexOf(heads[id]!)] : [],
            ),
          ),
        );
        if (!spec) return null;
        const newline = caretState.update({ ...spec, filter: false });
        if (newline.newSelection.ranges.length !== locations.length)
          return null;
        heads = heads.map(
          (at) => newline.newSelection.ranges[locations.indexOf(at)]!.head,
        );
        parking = parking.map(
          (at) => newline.newSelection.ranges[locations.indexOf(at)]!.head,
        );
        current = newline.state;
        changes = changes.compose(newline.changes);
      }
      const a = changes.mapPos(from, -1),
        b = changes.mapPos(to, 1);
      source = current.doc.sliceString(a, b);
      if (heads.length !== cell.spans.length) return null;
      offsets = heads.map((at) => Math.max(0, at - a));
      parkedOffsets = parking.map((at) => Math.max(0, at - a));
      // The sentinel belongs to the scratch paragraph, not the cell. A cut
      // from its beginning can otherwise keep a boundary before the right style.
      if (cell.spans[0]!.from === 0 && source.startsWith(inlineStyleBoundary)) {
        source = source.slice(inlineStyleBoundary.length);
        offsets = offsets.map((offset) =>
          Math.max(0, offset - inlineStyleBoundary.length),
        );
        parkedOffsets = parkedOffsets.map((offset) =>
          Math.max(0, offset - inlineStyleBoundary.length),
        );
      }
      const normalize = (value: string) =>
        value.replaceAll("\n\n", "<br>").replaceAll("\n", "<br>");
      offsets = offsets.map(
        (offset) => normalize(source.slice(0, offset)).length,
      );
      parkedOffsets = parkedOffsets.map(
        (offset) => normalize(source.slice(0, offset)).length,
      );
      source = normalize(source);
    } else if (kind !== "delete" && starts[0]) {
      source = "<br>";
      offsets = [4];
    }
    // Keep unchanged bytes and their position mapping outside the actual edit.
    let before = 0,
      after = 0;
    while (
      before < cell.text.length &&
      before < source.length &&
      cell.text[before] === source[before]
    )
      before++;
    while (
      after < cell.text.length - before &&
      after < source.length - before &&
      cell.text[cell.text.length - 1 - after] ===
        source[source.length - 1 - after]
    )
      after++;
    edits.push({
      from: cell.from + before,
      to: cell.to - after,
      insert: source.slice(before, source.length - after),
    });
    cell.spans.forEach((span, id) => {
      if (starts[id])
        positions.set(span.id, { from: cell.from, offset: offsets[id]! });
    });
    cellParked.forEach(({ id }, index) =>
      parkedPositions.set(id, {
        from: cell.from,
        offset: parkedOffsets[index]!,
      }),
    );
  }
  if (positions.size !== tableIds.length) return null;
  const changes = state.changes(edits.sort((a, b) => a.from - b.from));
  const tableCarets = tableIds.map((id) => {
    const position = positions.get(id)!;
    return EditorSelection.cursor(
      changes.mapPos(position.from, -1) + position.offset,
    );
  });
  const mappedParked = parkedPoints.map((at, id) => {
    const position = parkedPositions.get(id);
    return position
      ? changes.mapPos(position.from, -1) + position.offset
      : changes.mapPos(at);
  });
  let composed = changes;
  let finalTable = tableCarets;
  let finalOrdinary: readonly (typeof state.selection.main)[] = [];
  let finalParked = mappedParked.slice(ordinary.length * 2);
  let effects: TransactionSpec["effects"];
  if (ordinary.length) {
    const current = state.update({
      changes,
      selection: EditorSelection.create(
        ordinary.map((_id, index) =>
          EditorSelection.range(
            mappedParked[index * 2]!,
            mappedParked[index * 2 + 1]!,
          ),
        ),
      ),
      filter: false,
    }).state;
    const built = balance(current, kind, boundaryCaret, [
      ...tableCarets.map((range) => range.head),
      ...finalParked,
    ]);
    if (!built) return null;
    const step = current.update({ ...built.transaction, filter: false });
    composed = composed.compose(step.changes);
    finalTable = tableIds.map((_id, index) =>
      EditorSelection.cursor(built.parked[index]!),
    );
    finalOrdinary = step.newSelection.ranges;
    finalParked = built.parked.slice(tableIds.length);
    effects = step.effects;
  }
  const selection = EditorSelection.create(
    state.selection.ranges.map((_range, id) =>
      tableIds.includes(id)
        ? finalTable[tableIds.indexOf(id)]!
        : finalOrdinary[ordinary.indexOf(id)]!,
    ),
    state.selection.mainIndex,
  );
  if (selection.ranges.length !== state.selection.ranges.length) return null;
  return {
    parked: finalParked,
    transaction: {
      changes: composed,
      selection,
      annotations: isolateHistory.of("full"),
      effects:
        kind === "delete"
          ? effects
          : [
              ...(effects ? [effects].flat() : []).filter(
                (effect) => !effect.is(setTypingStyles),
              ),
              setTypingStyles.of([
                ...(effects ? [effects].flat() : []).flatMap((effect) =>
                  effect.is(setTypingStyles) ? effect.value : [],
                ),
                ...tableIds.map((id) => ({
                  at: selection.ranges[id]!.head,
                  flags: caretStyleFlags(
                    state,
                    state.selection.ranges[id]!.from,
                  ),
                  allowCode: true,
                })),
              ]),
            ],
      scrollIntoView: true,
      userEvent:
        kind === "delete"
          ? "delete.selection"
          : kind === "line"
            ? "input.newline"
            : "input.new-paragraph",
    },
  };
}
