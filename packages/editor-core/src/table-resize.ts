import {
  EditorSelection,
  type EditorState,
  type Text,
  type TransactionSpec,
} from "@codemirror/state";
import { findTablePosition, parseTableRow, readTableSource } from "./table.js";
import { isolateHistory } from "@codemirror/commands";

export interface TableResizeSize {
  readonly columns: number;
  readonly rows: number;
}
export interface TableResizeTarget extends TableResizeSize {
  readonly from: number;
  readonly to: number;
  readonly cells: readonly (readonly string[])[];
}
export interface TableResizeImpact {
  readonly removedRows: number;
  readonly removedColumns: number;
  readonly nonEmptyCells: number;
}
export const tableResizeLimits = Object.freeze({ columns: 200, rows: 2000 });
interface Snapshot {
  readonly document: Text;
  readonly selection: EditorSelection;
  readonly from: number;
  readonly to: number;
  readonly row: number;
  readonly column: number;
}
// A prepared modal owns only its immutable snapshot. Keys disappear with the
// modal; no document-global resize draft or second editable source is stored.
const snapshots = new WeakMap<TableResizeTarget, Snapshot>();

export function validTableResizeSize(size: TableResizeSize): boolean {
  return (
    Number.isInteger(size.columns) &&
    size.columns >= 1 &&
    size.columns <= tableResizeLimits.columns &&
    Number.isInteger(size.rows) &&
    size.rows >= 0 &&
    size.rows <= tableResizeLimits.rows
  );
}
export function canResizeTable(state: EditorState): boolean {
  if (state.readOnly) return false;
  const target = findTablePosition(state);
  return (
    target !== null &&
    state.selection.main.from >= target.from &&
    state.selection.main.to <= target.to
  );
}
export function prepareTableResize(
  state: EditorState,
  cell?: {
    readonly from: number;
    readonly to: number;
    readonly row: number;
    readonly column: number;
  },
): TableResizeTarget | null {
  if (state.readOnly) return null;
  const position = cell ?? findTablePosition(state);
  if (
    !position ||
    state.selection.main.from < position.from ||
    state.selection.main.to > position.to
  )
    return null;
  const transport = readTableSource(state, position.from, position.to);
  if (!transport) return null;
  const rows = transport.source.split("\n");
  const target: TableResizeTarget = Object.freeze({
    from: position.from,
    to: position.to,
    columns: transport.model.header.length,
    rows: transport.model.rows.length,
    cells: Object.freeze(
      rows
        .filter((_, index) => index !== 1)
        .map((row) =>
          Object.freeze(parseTableRow(row).map((cell) => cell.text)),
        ),
    ),
  });
  snapshots.set(target, {
    document: state.doc,
    selection: state.selection,
    from: position.from,
    to: position.to,
    row: cell ? cell.row : Math.max(0, position.row + 1),
    column: position.column,
  });
  return target;
}
export function getTableResizeImpact(
  target: TableResizeTarget,
  size: TableResizeSize,
): TableResizeImpact | null {
  if (!validTableResizeSize(size)) return null;
  let nonEmptyCells = 0;
  target.cells.forEach((row, rowIndex) =>
    row.forEach((cell, column) => {
      if (
        (rowIndex > size.rows ||
          (size.columns < target.columns && column >= size.columns)) &&
        cell.trim() !== ""
      )
        nonEmptyCells++;
    }),
  );
  return {
    removedRows: Math.max(0, target.rows - size.rows),
    removedColumns: Math.max(0, target.columns - size.columns),
    nonEmptyCells,
  };
}
export function createTableResizeSelectionRestore(
  state: EditorState,
  target: TableResizeTarget,
): TransactionSpec | null {
  const snapshot = snapshots.get(target);
  return snapshot?.document === state.doc
    ? { selection: snapshot.selection }
    : null;
}

function rowEnd(text: string) {
  let end = text.length;
  while (end > 0 && /[ \t]/u.test(text[end - 1]!)) end--;
  const last = parseTableRow(text).at(-1);
  return {
    end,
    trailing: text[end - 1] === "|" && Boolean(last && last.to < end),
  };
}
function extendRow(text: string, values: readonly string[]): string {
  const { end, trailing } = rowEnd(text);
  if (trailing)
    return (
      text.slice(0, end) +
      values.map((value) => ` ${value} |`).join("") +
      text.slice(end)
    );
  return (
    text +
    values.map((value) => ` | ${value}`).join("") +
    (values.at(-1) === "" ? " |" : "")
  );
}
function truncateRow(text: string, columns: number): string {
  const cells = parseTableRow(text);
  if (cells.length <= columns) return text;
  const kept = cells[columns - 1]!;
  const boundary = text.indexOf("|", kept.to);
  if (boundary < 0) return text;
  const { end, trailing } = rowEnd(text);
  // An empty final cell requires a closing pipe, including in a formerly
  // pipe-less row; otherwise Markdown would read it as the preceding column.
  const closing = trailing || kept.text === "";
  return (
    text.slice(0, boundary + (closing ? 1 : 0)) +
    (trailing ? text.slice(end) : "")
  );
}

export function createTableResizeTransaction(
  state: EditorState,
  target: TableResizeTarget,
  size: TableResizeSize,
): TransactionSpec | null {
  const snapshot = snapshots.get(target);
  if (
    state.readOnly ||
    snapshot?.document !== state.doc ||
    !validTableResizeSize(size)
  )
    return null;
  const transport = readTableSource(state, snapshot.from, snapshot.to);
  if (!transport) return null;
  const columns = transport.model.header.length,
    rows = transport.model.rows.length;
  if (size.columns === columns && size.rows === rows)
    return { selection: snapshot.selection };
  const edits: { from: number; to: number; insert: string }[] = [];
  const replace = (from: number, oldText: string, newText: string) => {
    if (oldText === newText) return;
    let prefix = 0,
      suffix = 0;
    while (
      prefix < oldText.length &&
      prefix < newText.length &&
      oldText[prefix] === newText[prefix]
    )
      prefix++;
    while (
      suffix < oldText.length - prefix &&
      suffix < newText.length - prefix &&
      oldText[oldText.length - 1 - suffix] ===
        newText[newText.length - 1 - suffix]
    )
      suffix++;
    edits.push({
      from: from + prefix,
      to: from + oldText.length - suffix,
      insert: newText.slice(prefix, newText.length - suffix),
    });
  };
  if (size.columns !== columns) {
    const kept = Math.min(rows, size.rows) + 2;
    transport.lines.slice(0, kept).forEach((line, index) => {
      const text = state.doc.sliceString(line.body, line.to);
      if (size.columns < columns)
        replace(line.body, text, truncateRow(text, size.columns));
      else if (index < 2)
        replace(
          line.body,
          text,
          extendRow(
            text,
            Array<string>(size.columns - columns).fill(
              index === 1 ? "---" : "",
            ),
          ),
        );
      // Short body rows already represent implicit empty cells in GFM. Keep
      // their exact bytes on expansion; previously hidden extra cells survive.
    });
  }
  if (size.rows < rows)
    edits.push({
      from: transport.lines[size.rows + 1]!.to,
      to: snapshot.to,
      insert: "",
    });
  else if (size.rows > rows) {
    const row =
      transport.continuation +
      `| ${Array<string>(size.columns).fill("").join(" | ")} |`;
    edits.push({
      from: snapshot.to,
      to: snapshot.to,
      insert: Array<string>(size.rows - rows)
        .fill(row)
        .map((row) => state.lineBreak + row)
        .join(""),
    });
  }
  const changes = state.changes(edits);
  let selection = snapshot.selection.map(changes);
  if (snapshot.row > size.rows || snapshot.column >= size.columns) {
    const row = Math.min(snapshot.row, size.rows),
      column = Math.min(snapshot.column, size.columns - 1);
    const doc = changes.apply(state.doc),
      from = changes.mapPos(snapshot.from, -1);
    const index = row === 0 ? 0 : row + 1;
    const line = doc.line(doc.lineAt(from).number + index);
    const prefix =
      transport.lines[index]?.prefix.length ?? transport.continuation.length;
    // The table starts after any first-line container marks.
    const body = index === 0 ? from : line.from + prefix;
    const cell = parseTableRow(doc.sliceString(body, line.to))[column];
    const at = cell ? body + cell.to : line.to;
    selection = EditorSelection.create(
      selection.ranges.map((range, index) =>
        index === selection.mainIndex ? EditorSelection.cursor(at) : range,
      ),
      selection.mainIndex,
    );
  }
  return {
    changes,
    selection,
    scrollIntoView: true,
    userEvent: "input.table.resize",
    annotations: isolateHistory.of("full"),
  };
}
