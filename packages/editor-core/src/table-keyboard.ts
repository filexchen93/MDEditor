import { isolateHistory } from "@codemirror/commands";
import { recordLiteralSelection } from "./selection-history.js";
import {
  EditorSelection,
  type EditorState,
  type TransactionSpec,
} from "@codemirror/state";
import {
  createTableEditTransaction,
  findTablePosition,
  readTableSource,
  tableCellRange,
} from "./table.js";

export type TableKeyboardCommand = "selectCell" | "selectRow" | "deleteRow";
const platform = typeof navigator === "undefined" ? "" : navigator.platform;
export function matchTableKeyboardShortcut(
  event: Pick<
    KeyboardEvent,
    "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey"
  >,
  runtimePlatform = platform,
): TableKeyboardCommand | null {
  const apple = /Mac|iPhone|iPad|iPod/u.test(runtimePlatform);
  if (
    event.altKey ||
    (apple ? !event.metaKey || event.ctrlKey : !event.ctrlKey || event.metaKey)
  )
    return null;
  if (event.shiftKey) return event.key === "Backspace" ? "deleteRow" : null;
  const key = event.key.toLowerCase();
  return key === "e" ? "selectCell" : key === "l" ? "selectRow" : null;
}

/** Resolve a table-owned shortcut; an empty transaction consumes a protected boundary. */

export interface TableKeyboardOwner {
  readonly from: number;
  readonly to: number;
  readonly row: number;
  readonly column: number;
}
export function prepareTableKeyboardCommand(
  state: EditorState,
  command: TableKeyboardCommand,
  owner?: TableKeyboardOwner,
) {
  if (state.selection.ranges.length !== 1) return null;
  let target = findTablePosition(state);
  if (owner) {
    if (
      !Number.isInteger(owner.row) ||
      !Number.isInteger(owner.column) ||
      owner.from < 0 ||
      owner.to > state.doc.length ||
      owner.from >= owner.to
    )
      return null;
    target = findTablePosition(
      state.update({
        selection: EditorSelection.cursor(Math.min(owner.from + 1, owner.to)),
      }).state,
    );
    if (
      !target ||
      target.from !== owner.from ||
      target.to !== owner.to ||
      owner.row < 0 ||
      owner.row > target.rowCount ||
      owner.column < 0 ||
      owner.column >= target.columnCount
    )
      return null;
    target = { ...target, row: owner.row - 1, column: owner.column };
  } else if (!target) {
    const position = state.selection.main.head;
    if (
      position <= 0 ||
      state.doc.lineAt(position - 1).number !==
        state.doc.lineAt(position).number
    )
      return null;
    target = findTablePosition(
      state.update({ selection: EditorSelection.cursor(position - 1) }).state,
    );
  }
  if (!target || target.row === -2) return null;
  const row = target.row + 1,
    cell = tableCellRange(state, target.from, target.to, row, target.column);
  if (!cell) return null;
  const line = state.doc.lineAt(cell.from);
  let transaction: TransactionSpec;
  if (command === "selectCell" || command === "selectRow")
    transaction = {
      selection:
        command === "selectCell"
          ? EditorSelection.single(cell.from, cell.to)
          : EditorSelection.single(line.from, line.to),
      userEvent: "select.table." + (command === "selectCell" ? "cell" : "row"),
      scrollIntoView: true,
    };
  else if (
    state.readOnly ||
    row === 0 ||
    state.doc.lineAt(state.selection.main.from).number !== line.number
  )
    transaction = {};
  else {
    const transport = readTableSource(state, target.from, target.to);
    if (!transport) return null;
    const position =
      cell.from < line.to ? cell.from : transport.lines[row + 1]!.body;
    const planning = state.update({
      selection: EditorSelection.cursor(position),
    }).state;
    transaction = createTableEditTransaction(planning, "deleteRow") ?? {};
    if (owner && transaction.changes) {
      const updated = state.update(transaction),
        from = updated.changes.mapPos(target.from, -1),
        to = updated.changes.mapPos(target.to, 1);
      const model = readTableSource(updated.state, from, to)?.model;
      if (model) {
        const next = tableCellRange(
          updated.state,
          from,
          to,
          Math.min(row, model.rows.length),
          target.column,
        );
        if (next)
          transaction = {
            ...transaction,
            selection: EditorSelection.cursor(next.from),
          };
      }
    }
    transaction = {
      ...transaction,
      annotations: isolateHistory.of("full"),
      effects: recordLiteralSelection.of(),
    };
  }
  return { ...target, row, cell, transaction };
}
