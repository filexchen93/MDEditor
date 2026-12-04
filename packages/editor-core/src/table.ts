import { ensureSyntaxTree } from "@codemirror/language";
import { syntaxTreeAt } from "./syntax-context.js";
import {
  EditorSelection,
  Text,
  type EditorState,
  type TransactionSpec,
} from "@codemirror/state";
import { containerBreakText, lineContentStart } from "./container-prefix.js";
import { isolateHistory } from "@codemirror/commands";
import { recordLiteralSelection } from "./selection-history.js";
import { tableSortOrder, tableSortText } from "./table-sort.js";
import { formatTableSourceRows } from "./table-source-format.js";

export type TableAlignment = "default" | "left" | "center" | "right";
export interface TableAlignmentFeedback {
  readonly columnCount: number;
  readonly pressed: Readonly<Record<TableAlignment, boolean | "mixed">>;
}

/** Preview coordinates: row zero is the header, including omitted empty cells. */
export interface TableCellOwner {
  readonly from: number;
  readonly to: number;
  readonly row: number;
  readonly column: number;
  readonly selecting?: boolean;
  readonly anchorRow?: number;
  readonly anchorColumn?: number;
}

export function tableSelectionBounds(cell: TableCellOwner) {
  return {
    top: Math.min(cell.row, cell.anchorRow ?? cell.row),
    bottom: Math.max(cell.row, cell.anchorRow ?? cell.row),
    left: Math.min(cell.column, cell.anchorColumn ?? cell.column),
    right: Math.max(cell.column, cell.anchorColumn ?? cell.column),
  };
}

export function tableAlignmentColumns(
  cell: Pick<TableCellOwner, "column" | "selecting" | "anchorColumn">,
) {
  const anchor = cell.selecting
    ? (cell.anchorColumn ?? cell.column)
    : cell.column;
  return {
    left: Math.min(cell.column, anchor),
    right: Math.max(cell.column, anchor),
  };
}

export function tableAlignmentFeedback(
  alignments: readonly TableAlignment[],
  cell: Parameters<typeof tableAlignmentColumns>[0],
): TableAlignmentFeedback | undefined {
  const { left, right } = tableAlignmentColumns(cell);
  if (
    !Number.isInteger(left) ||
    !Number.isInteger(right) ||
    left < 0 ||
    right >= alignments.length
  )
    return undefined;
  const first = alignments[left]!;
  const pressed: Record<TableAlignment, boolean | "mixed"> = {
    default: false,
    left: false,
    center: false,
    right: false,
  };
  let uniform = true;
  for (let index = left; index <= right; index++) {
    const alignment = alignments[index]!;
    pressed[alignment] = "mixed";
    if (alignment !== first) uniform = false;
  }
  if (uniform) pressed[first] = true;
  return { columnCount: right - left + 1, pressed };
}

export type TableEditCommand =
  | "addRowBefore"
  | "addRowAfter"
  | "deleteRow"
  | "deleteSelectedRows"
  | "duplicateRow"
  | "moveRowUp"
  | "moveRowDown"
  | "addColumnBefore"
  | "addColumnAfter"
  | "deleteColumn"
  | "deleteSelectedColumns"
  | "moveColumnLeft"
  | "moveColumnRight"
  | "sortColumnAscending"
  | "sortColumnDescending"
  | "formatTableSource"
  | "alignDefault"
  | "alignLeft"
  | "alignCenter"
  | "alignRight";

type TableSortCommand = "sortColumnAscending" | "sortColumnDescending";

type TableSelectionDelete = "deleteSelectedRows" | "deleteSelectedColumns";

export const tableAlignmentCommands = [
  "alignDefault",
  "alignLeft",
  "alignCenter",
  "alignRight",
] as const satisfies readonly TableEditCommand[];

export function isTableAlignmentCommand(
  command: TableEditCommand,
): command is (typeof tableAlignmentCommands)[number] {
  return tableAlignmentCommands.some((alignment) => alignment === command);
}

export function isTableSelectionDelete(
  command: TableEditCommand,
): command is TableSelectionDelete {
  return (
    command === "deleteSelectedRows" || command === "deleteSelectedColumns"
  );
}

export function isTableSortCommand(
  command: TableEditCommand,
): command is TableSortCommand {
  return (
    command === "sortColumnAscending" || command === "sortColumnDescending"
  );
}

export type TableEditAvailability = Readonly<
  Partial<Record<TableEditCommand, boolean>>
>;

export interface TableContextMenuActions {
  readonly availability: TableEditAvailability;
  readonly cellElement?: HTMLElement;
  readonly keyboardTrigger?: HTMLElement;
  readonly selectionRect?: DOMRect;
  readonly clearSelection?: () => boolean;
  readonly selectAxis?: (axis: "row" | "column") => boolean;
  readonly run: (command: TableEditCommand) => boolean;
}

export interface GfmTableModel {
  readonly header: readonly string[];
  readonly alignments: readonly TableAlignment[];
  readonly rows: readonly (readonly string[])[];
}

export interface ParsedCell {
  readonly text: string;
  readonly from: number;
  readonly to: number;
}

interface TableContext {
  readonly from: number;
  readonly to: number;
  readonly model: GfmTableModel;
  readonly row: number;
  readonly column: number;
  readonly transport: TableSource;
}

export interface TableSource {
  readonly source: string;
  readonly model: GfmTableModel;
  readonly lines: readonly {
    readonly from: number;
    readonly body: number;
    readonly to: number;
    readonly prefix: string;
  }[];
  readonly continuation: string;
}

function isEscaped(text: string, index: number): boolean {
  let slashes = 0;
  for (let cursor = index - 1; cursor >= 0 && text[cursor] === "\\"; cursor--) {
    slashes += 1;
  }
  return slashes % 2 === 1;
}

function delimiterPositions(text: string): number[] {
  const positions: number[] = [];
  let codeMarkerLength = 0;
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === "`" && !isEscaped(text, index)) {
      let length = 1;
      while (text[index + length] === "`") length += 1;
      codeMarkerLength = codeMarkerLength === length ? 0 : length;
      index += length - 1;
      continue;
    }
    if (
      text[index] === "|" &&
      codeMarkerLength === 0 &&
      !isEscaped(text, index)
    ) {
      positions.push(index);
    }
  }
  return positions;
}

export function parseTableRow(text: string): ParsedCell[] {
  return parseRow(text);
}

function parseRow(text: string, includePadding = false): ParsedCell[] {
  const delimiters = delimiterPositions(text);
  if (delimiters.length === 0) return [];
  const firstNonSpace = text.search(/\S/u);
  const lastNonSpace = text.search(/\S(?=\s*$)/u);
  const hasLeadingPipe = firstNonSpace >= 0 && delimiters[0] === firstNonSpace;
  const hasTrailingPipe =
    lastNonSpace >= 0 && delimiters.at(-1) === lastNonSpace;
  const boundaries = [
    ...(hasLeadingPipe ? [] : [-1]),
    ...delimiters,
    ...(hasTrailingPipe ? [] : [text.length]),
  ];
  const cells: ParsedCell[] = [];
  for (let index = 0; index < boundaries.length - 1; index += 1) {
    const rawFrom = (boundaries[index] ?? -1) + 1;
    const rawTo = boundaries[index + 1] ?? text.length;
    let from = rawFrom;
    let to = rawTo;
    if (!includePadding) {
      while (from < to && /[ \t]/u.test(text[from] ?? "")) from += 1;
      while (to > from && /[ \t]/u.test(text[to - 1] ?? "")) to -= 1;
      if (from === to) from = to = rawFrom + Math.min(1, rawTo - rawFrom);
    }
    cells.push({ text: text.slice(from, to), from, to });
  }
  return cells;
}

/** Remove only parsed outer marks; offsets still refer to canonical Markdown. */
export function readTableSource(
  state: EditorState,
  from: number,
  to: number,
): TableSource | null {
  if (from < 0 || to > state.doc.length || from >= to) return null;
  const tree = ensureSyntaxTree(state, to, 50);
  if (!tree) return null;
  const first = state.doc.lineAt(from);
  const start = Math.max(from, lineContentStart(state, first, tree));
  let node = tree.resolve(start, 1);
  while (node.parent && node.name !== "Table") node = node.parent;
  if (node.name !== "Table" || node.from !== start || node.to !== to)
    return null;
  const last = state.doc.lineAt(Math.max(from, to - 1));
  const lines = [];
  const content: string[] = [];
  for (let number = first.number; number <= last.number; number++) {
    const line = state.doc.line(number);
    const body = Math.max(from, lineContentStart(state, line, tree));
    const end = Math.min(to, line.to);
    const prefix = state.doc.sliceString(Math.max(from, line.from), body);
    lines.push({ from: line.from, body, to: end, prefix });
    content.push(state.doc.sliceString(body, end));
  }
  const source = content.join("\n");
  const model = parseGfmTable(source);
  if (!model) return null;
  return {
    source,
    model,
    lines,
    continuation:
      containerBreakText(state, node, "line")?.slice(1) ??
      state.doc.sliceString(first.from, start),
  };
}

/** Serialize the local table payload while keeping each outer container line. */
export function serializeTableSource(
  transport: TableSource,
  model: GfmTableModel,
): string {
  return serializeGfmTable(model)
    .split("\n")
    .map(
      (line, index) =>
        (transport.lines[index]?.prefix ?? transport.continuation) + line,
    )
    .join("\n");
}

/** Canonical offsets (LF internally), including cells omitted from short rows. */
export function tableCellRange(
  state: EditorState,
  tableFrom: number,
  tableTo: number,
  row: number,
  column: number,
): (ParsedCell & { readonly missing: boolean }) | null {
  const transport = readTableSource(state, tableFrom, tableTo);
  if (!transport || row < 0 || column < 0) return null;
  const line = transport.lines[row === 0 ? 0 : row + 1];
  if (!line) return null;
  const cells = parseRow(state.doc.sliceString(line.body, line.to));
  const cell = cells[column];
  const offset = line.body;
  return cell
    ? {
        ...cell,
        from: offset + cell.from,
        to: offset + cell.to,
        missing: false,
      }
    : { from: line.to, to: line.to, text: "", missing: true };
}

/** Keep a cell on one physical line and keep literal pipes inside that cell. */
export function normalizeTableCellInput(value: string): string {
  return value
    .replace(/\r\n?|\n/gu, "<br>")
    .replace(/\|/gu, (pipe, offset: number, text: string) =>
      isEscaped(text, offset) ? pipe : "\\|",
    );
}

export function createTableCellEdit(
  state: EditorState,
  tableFrom: number,
  tableTo: number,
  row: number,
  column: number,
  value: string,
): TransactionSpec | null {
  if (state.readOnly) return null;
  const transport = readTableSource(state, tableFrom, tableTo);
  if (!transport || column >= transport.model.header.length) return null;
  const { model } = transport;
  const cell = tableCellRange(state, tableFrom, tableTo, row, column);
  if (!cell) return null;
  const insert = normalizeTableCellInput(value);
  if (!cell.missing)
    return {
      changes: { from: cell.from, to: cell.to, insert },
      selection: EditorSelection.cursor(cell.from + insert.length),
      userEvent: "input.table.cell",
    };
  const line = state.doc.lineAt(cell.from);
  const values = [...(row === 0 ? model.header : (model.rows[row - 1] ?? []))];
  while (values.length < model.header.length) values.push("");
  values[column] = insert;
  const body = transport.lines[row === 0 ? 0 : row + 1]!.body;
  const prefix = state.doc.sliceString(line.from, body);
  const replacement = prefix + serializeRow(values);
  const target = parseRow(replacement.slice(prefix.length))[column];
  return {
    changes: { from: line.from, to: line.to, insert: replacement },
    selection: EditorSelection.cursor(
      line.from + prefix.length + (target?.to ?? 0),
    ),
    userEvent: "input.table.cell",
  };
}

/** Paste a rectangular range as one undoable table transaction. */
export function createTableRangePaste(
  state: EditorState,
  from: number,
  to: number,
  row: number,
  column: number,
  cells: readonly (readonly string[])[],
  caret?: Pick<TableCellOwner, "row" | "column">,
): TransactionSpec | null {
  if (
    state.readOnly ||
    !Number.isInteger(row) ||
    !Number.isInteger(column) ||
    row < 0 ||
    column < 0 ||
    !cells.length ||
    row + cells.length > 2000
  )
    return null;
  const transport = readTableSource(state, from, to);
  if (!transport) return null;
  const oldWidth = transport.model.header.length;
  const width = Math.max(
    oldWidth,
    column + Math.max(...cells.map((values) => values.length)),
  );
  if (width > 200) return null;
  const growth = width - oldWidth;
  const clipboardRows = cells.map((values) =>
    values.map(normalizeTableCellInput),
  );
  const headRow = caret?.row ?? row;
  const headColumn = caret?.column ?? column;
  const lineIndex = headRow === 0 ? 0 : headRow + 1;
  const headLine = transport.lines[lineIndex];
  let headBody = headLine
    ? state.doc.sliceString(headLine.body, headLine.to)
    : "";
  const replacements: { from: number; to: number; insert: string | Text }[] =
    [];
  transport.lines.forEach(({ body, to }, index) => {
    const delimiter = index === 1;
    const values = delimiter
      ? Array<string>(growth).fill("---")
      : (clipboardRows[(index === 0 ? 0 : index - 1) - row] ?? []);
    if (!values.length && !growth) return;
    const original = state.doc.sliceString(body, to);
    // A header needs every new column. Body rows only materialize the
    // pasted cells, except where new columns would expose authored overflow.
    const inserted = pasteAuthoredTableRow(
      original,
      delimiter ? oldWidth : column,
      values,
      oldWidth,
      width,
      index === 0 ? width : 0,
    );
    if (inserted !== original)
      replacements.push({ from: body, to, insert: inserted });
    if (index === lineIndex) headBody = inserted;
  });
  const extraRows: string[] = [];
  for (
    let index = transport.model.rows.length + 1;
    index < row + cells.length;
    index++
  ) {
    const values = clipboardRows[index - row] ?? [];
    extraRows.push(
      serializeRow(
        Array.from({ length: width }, (_, at) => values[at - column] ?? ""),
      ),
    );
  }
  const appended = Text.of([
    "",
    ...extraRows.map((body) => transport.continuation + body),
  ]);
  if (extraRows.length) replacements.push({ from: to, to, insert: appended });
  const changes = state.changes(replacements);
  const extraIndex = lineIndex - transport.lines.length;
  if (!headLine) headBody = extraRows[extraIndex] ?? "";
  const bodyStart = headLine
    ? changes.mapPos(headLine.body, -1)
    : changes.mapPos(to, 1) -
      appended.length +
      extraRows
        .slice(0, extraIndex)
        .reduce(
          (offset, body) =>
            offset + body.length + transport.continuation.length + 1,
          0,
        ) +
      1 +
      transport.continuation.length;
  return {
    changes,
    selection: EditorSelection.cursor(
      bodyStart + (parseRow(headBody)[headColumn]?.from ?? headBody.length),
    ),
    userEvent: "input.paste",
  };
}

function pasteAuthoredTableRow(
  source: string,
  column: number,
  values: readonly string[],
  oldWidth: number,
  width = oldWidth,
  minimumWidth = 0,
): string {
  const cells = parseRow(source);
  const raw = parseRow(source, true);
  const authored = Math.min(cells.length, oldWidth);
  const requested = values.length ? column + values.length : 0;
  const required = Math.max(
    requested,
    minimumWidth,
    cells.length > oldWidth ? width : 0,
  );
  if (!authored)
    return required
      ? serializeRow(
          Array.from(
            { length: required },
            (_, at) => values[at - column] ?? "",
          ),
        )
      : source;
  const last = raw[authored - 1]!;
  const append = required > authored;
  let result = source;
  if (append) {
    const hasPipe = source[last.to] === "|";
    const boundary = last.to + Number(hasPipe);
    const added = Array.from(
      { length: required - authored },
      (_, index) => values[authored + index - column] ?? "",
    );
    result =
      source.slice(0, boundary) +
      (hasPipe ? "" : "|") +
      added.map((value) => ` ${value} |`).join("") +
      source.slice(boundary);
  }
  for (
    let index = Math.min(authored, requested) - 1;
    index >= column;
    index--
  ) {
    const cell = cells[index]!;
    const value = values[index - column]!;
    if (value === cell.text) continue;
    const outerStart = index === 0 && raw[index]!.from === 0;
    const outerEnd =
      !append && value.trim() === "" && raw[index]!.to === source.length;
    const padding = value.endsWith("\\") && result[cell.to] === "|" ? " " : "";
    result =
      (outerStart ? "|" : "") +
      result.slice(0, cell.from) +
      value +
      padding +
      result.slice(cell.to) +
      (outerEnd ? "|" : "");
  }
  return result;
}

/** Empty the selected tokens in place, retaining authored rows and delimiters. */
export function createTableSelectionClear(
  state: EditorState,
  owner: TableCellOwner,
): TransactionSpec | null {
  if (
    state.readOnly ||
    !owner.selecting ||
    state.selection.ranges.length !== 1 ||
    state.selection.main.from < owner.from ||
    state.selection.main.to > owner.to
  )
    return null;
  // A restored rectangle can own an omitted cell with a shared source
  // offset. Validate the parsed table and logical coordinates directly.
  const table = readTableSource(state, owner.from, owner.to);
  if (!table) return null;
  const { top, bottom, left, right } = tableSelectionBounds(owner);
  if (
    ![top, bottom, left, right].every(Number.isInteger) ||
    top < 0 ||
    bottom > table.model.rows.length ||
    left < 0 ||
    right >= table.model.header.length
  )
    return null;
  const headLine = table.lines[owner.row === 0 ? 0 : owner.row + 1]!;
  let headBody = state.doc.sliceString(headLine.body, headLine.to);
  const replacements: { from: number; to: number; insert: string }[] = [];
  for (let row = top; row <= bottom; row++) {
    const line = table.lines[row === 0 ? 0 : row + 1]!;
    const text = state.doc.sliceString(line.body, line.to);
    const cells = parseRow(text);
    const selected = cells
      .slice(left, right + 1)
      .filter(({ text }) => text !== "");
    if (!selected.length) continue;
    let value = "";
    let from = 0;
    for (const cell of selected) {
      value += text.slice(from, cell.from);
      from = cell.to;
    }
    value += text.slice(from);
    // An emptied outer cell in an unwrapped row would otherwise become
    // padding outside a newly interpreted edge pipe.
    const raw = parseRow(text, true);
    if (selected[0] === cells[0] && raw[0]?.from === 0) value = "|" + value;
    if (selected.at(-1) === cells.at(-1) && raw.at(-1)?.to === text.length)
      value += "|";
    replacements.push({ from: line.body, to: line.to, insert: value });
    if (row === owner.row) headBody = value;
  }
  if (!replacements.length) return {};
  const changes = state.changes(replacements);
  return {
    changes,
    selection: EditorSelection.cursor(
      changes.mapPos(headLine.body, -1) +
        (parseRow(headBody)[owner.column]?.from ?? headBody.length),
    ),
    scrollIntoView: true,
    userEvent: "delete.table.selection",
  };
}

export function createTableReorder(
  state: EditorState,
  from: number,
  to: number,
  kind: "row" | "column",
  start: number,
  destination: number,
): TransactionSpec | null {
  if (state.readOnly || start === destination) return null;
  const transport = readTableSource(state, from, to);
  if (!transport) return null;
  const table = mutableModel(transport.model);
  if (kind === "row") {
    if (
      start < 1 ||
      destination < 1 ||
      start > table.rows.length ||
      destination > table.rows.length
    )
      return null;
    moveItem(table.rows, start - 1, destination - 1);
  } else {
    if (
      start < 0 ||
      destination < 0 ||
      start >= table.header.length ||
      destination >= table.header.length
    )
      return null;
    moveItem(table.header, start, destination);
    moveItem(table.alignments, start, destination);
    table.rows.forEach((values) => moveItem(values, start, destination));
  }
  const source = serializeTableSource(transport, table);
  return {
    changes: { from, to, insert: source.replace(/\n/gu, state.lineBreak) },
    selection: EditorSelection.cursor(
      from +
        cellAnchor(
          source,
          kind === "row" ? destination - 1 : -1,
          kind === "column" ? destination : 0,
          transport,
        ),
    ),
    userEvent: `input.table.reorder-${kind}`,
  };
}

function alignmentFromDelimiter(value: string): TableAlignment | null {
  const normalized = value.trim();
  if (!/^:?-{3,}:?$/u.test(normalized)) return null;
  if (normalized.startsWith(":") && normalized.endsWith(":")) return "center";
  if (normalized.startsWith(":")) return "left";
  if (normalized.endsWith(":")) return "right";
  return "default";
}

function normalizeRow(
  cells: readonly ParsedCell[],
  columnCount: number,
): string[] {
  return Array.from(
    { length: columnCount },
    (_, index) => cells[index]?.text ?? "",
  );
}

export function parseGfmTable(source: string): GfmTableModel | null {
  const lines = source.split(/\r?\n/u);
  if (lines.length < 2) return null;
  const header = parseRow(lines[0] ?? "");
  const delimiter = parseRow(lines[1] ?? "");
  if (header.length === 0 || delimiter.length !== header.length) return null;
  const alignments = delimiter.map(({ text }) => alignmentFromDelimiter(text));
  if (alignments.some((alignment) => alignment === null)) return null;
  return {
    header: header.map(({ text }) => text),
    alignments: alignments as TableAlignment[],
    rows: lines
      .slice(2)
      .map((line) => normalizeRow(parseRow(line), header.length)),
  };
}

function delimiterForAlignment(alignment: TableAlignment): string {
  switch (alignment) {
    case "left":
      return ":---";
    case "center":
      return ":---:";
    case "right":
      return "---:";
    default:
      return "---";
  }
}

function serializeRow(cells: readonly string[]): string {
  return `| ${cells.join(" | ")} |`;
}

export function serializeGfmTable(
  table: GfmTableModel,
  lineBreak = "\n",
): string {
  return [
    serializeRow(table.header),
    serializeRow(table.alignments.map(delimiterForAlignment)),
    ...table.rows.map(serializeRow),
  ].join(lineBreak);
}

export function findTablePosition(state: EditorState, includePadding = false) {
  const position = state.selection.main.head;
  const tree = syntaxTreeAt(state, state.selection.main.to);
  let node = tree.resolve(position, position === state.doc.length ? -1 : 1);
  while (node.name !== "Table") {
    if (node.parent === null) return null;
    node = node.parent;
  }
  const tableStartLine = state.doc.lineAt(node.from).number;
  const lastLine = state.doc.lineAt(Math.max(node.from, node.to - 1)).number;
  if (lastLine <= tableStartLine) return null;
  // Only read the header, delimiter and current row for toolbar feedback.
  // Moving a caret must not deserialize every body row of a large table.
  const headerSource = [tableStartLine, tableStartLine + 1].map((number) => {
    const line = state.doc.line(number);
    return state.doc.sliceString(
      Math.max(node.from, lineContentStart(state, line, tree)),
      Math.min(node.to, line.to),
    );
  });
  const header = parseGfmTable(headerSource.join("\n"));
  if (!header) return null;
  const currentLine = state.doc.lineAt(position);
  const relativeLine = currentLine.number - tableStartLine;
  const row =
    relativeLine === 0 ? -1 : relativeLine === 1 ? -2 : relativeLine - 2;
  const body = Math.max(node.from, lineContentStart(state, currentLine, tree));
  const rowSource = state.doc.sliceString(body, currentLine.to);
  const cells = parseRow(rowSource);
  const relativePosition = position - body;
  const hit = (includePadding ? parseRow(rowSource, true) : cells).findIndex(
    ({ from, to }) => relativePosition >= from && relativePosition <= to,
  );
  if (includePadding && (hit < 0 || hit >= header.header.length)) return null;
  const column = Math.min(Math.max(0, hit), header.header.length - 1);
  const cell = cells[column];
  return {
    from: node.from,
    to: node.to,
    row,
    column,
    cellPosition: cell
      ? body + Math.max(cell.from, Math.min(position - body, cell.to))
      : position,
    rowCount: lastLine - tableStartLine - 1,
    columnCount: header.header.length,
    alignments: header.alignments,
  };
}

function findTableContext(
  state: EditorState,
  target: NonNullable<ReturnType<typeof findTablePosition>>,
): TableContext | null {
  const transport = readTableSource(state, target.from, target.to);
  if (!transport) return null;
  return { ...target, model: transport.model, transport };
}

function tableCommandAvailable(
  target: NonNullable<ReturnType<typeof findTablePosition>>,
  command: TableEditCommand,
): boolean {
  switch (command) {
    case "sortColumnAscending":
    case "sortColumnDescending":
      return target.row >= -1 && target.rowCount >= 2;
    case "deleteRow":
    case "duplicateRow":
      return target.row >= 0 && target.row < target.rowCount;
    case "moveRowUp":
      return target.row > 0 && target.row < target.rowCount;
    case "moveRowDown":
      return target.row >= 0 && target.row < target.rowCount - 1;
    case "deleteColumn":
      return target.columnCount > 1;
    case "moveColumnLeft":
      return target.column > 0;
    case "moveColumnRight":
      return target.column < target.columnCount - 1;
    default:
      return true;
  }
}

/** Uses the same parsed target and boundary rules as structure commands. */
function tableEditPosition(
  state: EditorState,
  owner?: TableCellOwner,
  allowCellSelection = false,
): ReturnType<typeof findTablePosition> {
  if (!owner) {
    const main = state.selection.main;
    if (!main.empty) {
      if (!allowCellSelection || state.selection.ranges.length !== 1)
        return null;
      const caret = state.update({
        selection: EditorSelection.cursor(main.head),
        filter: false,
      }).state;
      const target = tableEditPosition(caret);
      if (!target || target.row < -1) return null;
      const line = state.doc.lineAt(main.head);
      const body = Math.max(
        target.from,
        lineContentStart(state, line, syntaxTreeAt(state, target.to)),
      );
      const cell = parseRow(state.doc.sliceString(body, line.to))[
        target.column
      ];
      return cell && main.from >= body + cell.from && main.to <= body + cell.to
        ? target
        : null;
    }
    const target = findTablePosition(state);
    if (target) return target;
    const position = state.selection.main.head;
    return position > 0 &&
      state.doc.lineAt(position).to === position &&
      state.doc.lineAt(position - 1).number ===
        state.doc.lineAt(position).number
      ? findTablePosition(
          state.update({ selection: EditorSelection.cursor(position - 1) })
            .state,
        )
      : null;
  }
  if (state.selection.ranges.length !== 1) return null;
  if (
    ![owner.from, owner.to, owner.row, owner.column].every(Number.isInteger) ||
    owner.from < 0 ||
    owner.to > state.doc.length ||
    owner.from >= owner.to
  )
    return null;
  const target = findTablePosition(
    state.update({
      selection: EditorSelection.cursor(owner.from + 1),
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
  // Feedback needs only the owned physical line, not every row in the table.
  const line = state.doc.line(
    state.doc.lineAt(owner.from).number + (owner.row === 0 ? 0 : owner.row + 1),
  );
  const body = Math.max(
    owner.from,
    lineContentStart(state, line, syntaxTreeAt(state, owner.to)),
  );
  const parsed = parseRow(state.doc.sliceString(body, line.to))[owner.column];
  const cell = parsed
    ? { from: body + parsed.from, to: body + parsed.to }
    : { from: line.to, to: line.to };
  const selection = state.selection.main;
  if (!cell || selection.from < cell.from || selection.to > cell.to)
    return null;
  return { ...target, row: owner.row - 1, column: owner.column };
}

export function getTableEditAvailability(
  state: EditorState,
  owner?: TableCellOwner,
): TableEditAvailability {
  if (state.readOnly) return {};
  return tableEditAvailability(
    state,
    owner,
    tableEditPosition(state, owner, true),
  );
}

export function getTableFormattingFeedback(
  state: EditorState,
  owner?: TableCellOwner,
) {
  if (state.readOnly) return { table: {}, tableAlignment: undefined };
  const target = tableEditPosition(state, owner, true);
  return {
    table: tableEditAvailability(state, owner, target),
    tableAlignment: target
      ? tableAlignmentFeedback(target.alignments, owner ?? target)
      : undefined,
  };
}

function tableEditAvailability(
  state: EditorState,
  owner: TableCellOwner | undefined,
  target: ReturnType<typeof tableEditPosition>,
): TableEditAvailability {
  if (!target) return {};
  if (!owner && !state.selection.main.empty)
    return {
      alignDefault: true,
      alignLeft: true,
      alignCenter: true,
      alignRight: true,
      formatTableSource: true,
      ...(tableCommandAvailable(target, "sortColumnAscending")
        ? { sortColumnAscending: true, sortColumnDescending: true }
        : {}),
    };
  const commands: readonly TableEditCommand[] = [
    "addRowBefore",
    "addRowAfter",
    "deleteRow",
    "duplicateRow",
    "moveRowUp",
    "moveRowDown",
    "addColumnBefore",
    "addColumnAfter",
    "deleteColumn",
    "moveColumnLeft",
    "moveColumnRight",
    "sortColumnAscending",
    "sortColumnDescending",
    "formatTableSource",
    ...tableAlignmentCommands,
  ];
  return {
    ...Object.fromEntries(
      commands.map((command) => [
        command,
        tableCommandAvailable(target, command) &&
          ((command !== "duplicateRow" &&
            command !== "formatTableSource" &&
            !isTableSortCommand(command)) ||
            state.selection.ranges.length === 1),
      ]),
    ),
    ...selectedTableDeletion(target, owner),
  };
}

function selectedTableDeletion(
  target: NonNullable<ReturnType<typeof findTablePosition>>,
  owner?: TableCellOwner,
): Partial<Record<TableSelectionDelete, boolean>> {
  if (!owner?.selecting) return {};
  const { top, bottom, left, right } = tableSelectionBounds(owner);
  if (
    ![top, bottom, left, right].every(Number.isInteger) ||
    top < 0 ||
    bottom > target.rowCount ||
    left < 0 ||
    right >= target.columnCount
  )
    return {};
  return {
    ...(top < bottom ? { deleteSelectedRows: top > 0 } : {}),
    ...(left < right
      ? { deleteSelectedColumns: right - left + 1 < target.columnCount }
      : {}),
  };
}

function removeAuthoredColumns(
  text: string,
  left: number,
  right: number,
): string {
  const cells = parseRow(text, true);
  const first = cells[left];
  if (!first) return text;
  if (left === 0 && right >= cells.length - 1) return "|  |";
  const last = cells[Math.min(right, cells.length - 1)]!;
  let from = first.from;
  let to = last.to;
  // Keep the joining pipe as a leading pipe when removing an unwrapped
  // prefix; exposed cell text may otherwise start a quote or a new block.
  if (right < cells.length - 1) {
    if (left > 0 || from > 0) to++;
  } else if (text[to] === "|") from--;
  const result = text.slice(0, from) + text.slice(to);
  const remaining = parseRow(result, true);
  if (remaining.length === 0)
    return delimiterPositions(result).length ? "|  |" : `|${result}|`;
  // A one-cell row needs outer pipes to stay in the parsed table, including
  // after another shortened row. Keep its original content and padding.
  if (remaining.length === 1) {
    const cell = remaining[0]!;
    return `${cell.from === 0 ? "|" : ""}${result}${cell.to === result.length ? "|" : ""}`;
  }
  return result;
}

export function prepareTableSelectionDeletion(
  state: EditorState,
  command: TableSelectionDelete,
  owner?: TableCellOwner,
) {
  if (state.readOnly || !owner) return null;
  const target = tableEditPosition(state, owner);
  if (!target || !selectedTableDeletion(target, owner)[command]) return null;
  const transport = readTableSource(state, target.from, target.to);
  if (!transport) return null;
  const { top, bottom, left, right } = tableSelectionBounds(owner);
  const lines = transport.lines;
  const deletingRows = command === "deleteSelectedRows";
  let row = owner.row;
  let column = owner.column;
  let changes;
  let body: string;
  let destination: TableSource["lines"][number];
  if (deletingRows) {
    const previous = lines[top === 1 ? 1 : top]!;
    const after = lines[bottom + 2];
    changes = state.changes(
      after
        ? { from: lines[top + 1]!.from, to: after.from }
        : { from: previous.to, to: lines[bottom + 1]!.to },
    );
    row = after ? top : top - 1;
    destination = after ?? lines[row === 0 ? 0 : row + 1]!;
    body = state.doc.sliceString(destination.body, destination.to);
  } else {
    const rows = lines.map(({ body, to }) =>
      removeAuthoredColumns(state.doc.sliceString(body, to), left, right),
    );
    const line = row === 0 ? 0 : row + 1;
    destination = lines[line]!;
    body = rows[line]!;
    column = Math.min(left, target.columnCount - (right - left + 1) - 1);
    changes = state.changes(
      lines.flatMap(({ body, to }, index) =>
        rows[index] === state.doc.sliceString(body, to)
          ? []
          : [{ from: body, to, insert: rows[index]! }],
      ),
    );
  }
  const offset = parseRow(body)[column]?.from ?? body.length;
  const transaction: TransactionSpec = {
    changes,
    selection: EditorSelection.cursor(
      changes.mapPos(destination.body, -1) + offset,
    ),
    scrollIntoView: true,
    userEvent: `input.table.${command}`,
  };
  return { row, column, transaction };
}

function sortTableRows(
  state: EditorState,
  target: NonNullable<ReturnType<typeof findTablePosition>>,
  command: TableSortCommand,
): TransactionSpec | null {
  if (state.selection.ranges.length !== 1) return null;
  const transport = readTableSource(state, target.from, target.to);
  if (!transport) return null;
  const tree = syntaxTreeAt(state, target.to);
  const rows = transport.lines.slice(2).map(({ body }) => {
    const to = state.doc.lineAt(body).to;
    const text = state.doc.sliceString(body, to);
    const cell = parseRow(text)[target.column];
    const key = cell
      ? tableSortText(state, tree, body + cell.from, body + cell.to)
      : "";
    return { body, to, text, key };
  });
  const order = tableSortOrder(
    rows.map(({ key }) => key),
    command === "sortColumnDescending",
  );
  const changes = state.changes(
    rows.flatMap(({ body, to, text }, index) => {
      const sorted = rows[order[index]!]!.text;
      return sorted === text ? [] : [{ from: body, to, insert: sorted }];
    }),
  );
  if (changes.empty) return {};
  let selection = state.selection;
  if (target.row >= 0) {
    const old = rows[target.row]!;
    const destination = rows[order.indexOf(target.row)]!;
    const newFrom = changes.mapPos(destination.body, -1);
    const mapCaret = (at: number) =>
      newFrom + Math.max(0, Math.min(at - old.body, old.text.length));
    selection = EditorSelection.single(
      mapCaret(selection.main.anchor),
      mapCaret(selection.main.head),
    );
  }
  return {
    changes,
    selection,
    effects: recordLiteralSelection.of(),
    annotations: isolateHistory.of("full"),
    userEvent: `input.table.${command}`,
    scrollIntoView: true,
  };
}

function mutableModel(model: GfmTableModel) {
  return {
    header: [...model.header],
    alignments: [...model.alignments],
    rows: model.rows.map((row) => [...row]),
  };
}

function moveItem<T>(items: T[], from: number, to: number): void {
  const [item] = items.splice(from, 1);
  if (item !== undefined) items.splice(to, 0, item);
}

function cellAnchor(
  serialized: string,
  row: number,
  column: number,
  transport: TableSource,
): number {
  const lines = serialized.split(/\r?\n/u);
  const lineIndex = row < 0 ? 0 : Math.min(row + 2, lines.length - 1);
  const before = lines
    .slice(0, lineIndex)
    .reduce((length, line) => length + line.length + 1, 0);
  const prefix = transport.lines[lineIndex]?.prefix ?? transport.continuation;
  const cells = parseRow((lines[lineIndex] ?? "").slice(prefix.length));
  const cell = cells[Math.min(column, Math.max(0, cells.length - 1))];
  return before + prefix.length + (cell?.from ?? 0);
}

function formatTableSourceTransaction(
  state: EditorState,
  context: TableContext,
): TransactionSpec | null {
  if (state.selection.ranges.length !== 1) return null;
  const { transport, from, to, column } = context;
  const rows = transport.lines.map((line) => {
    const source = state.doc.sliceString(line.body, line.to);
    return { source, cells: parseRow(source) };
  });
  const formatted = formatTableSourceRows(
    rows,
    transport.model.alignments,
    state.tabSize,
  );
  const changes = state.changes(
    transport.lines.flatMap((line, index) =>
      rows[index]!.source === formatted[index]
        ? []
        : [{ from: line.body, to: line.to, insert: formatted[index]! }],
    ),
  );
  if (changes.empty) return {};
  const draft = state.update({ changes, filter: false }).state;
  const verified = readTableSource(
    draft,
    changes.mapPos(from, -1),
    changes.mapPos(to, 1),
  );
  const sameRow = (before: readonly string[], after: readonly string[]) =>
    before.length === after.length &&
    before.every((value, index) => value === after[index]);
  if (
    !verified ||
    !sameRow(transport.model.header, verified.model.header) ||
    !sameRow(transport.model.alignments, verified.model.alignments) ||
    transport.model.rows.length !== verified.model.rows.length ||
    !transport.model.rows.every((row, index) =>
      sameRow(row, verified.model.rows[index]!),
    )
  )
    return null;

  const main = state.selection.main;
  const row =
    state.doc.lineAt(main.head).number - state.doc.lineAt(from).number;
  const line = transport.lines[row]!;
  const prior = rows[row]!.cells[column];
  const next = parseRow(formatted[row]!)[column];
  const mapPosition = (at: number) =>
    changes.mapPos(line.body, -1) +
    (prior && next
      ? next.from +
        Math.max(0, Math.min(at - line.body - prior.from, next.to - next.from))
      : formatted[row]!.length);
  return {
    changes,
    selection: EditorSelection.single(
      mapPosition(main.anchor),
      mapPosition(main.head),
    ),
    effects: recordLiteralSelection.of(),
    annotations: isolateHistory.of("full"),
    userEvent: "input.table.formatTableSource",
    scrollIntoView: true,
  };
}

/** Creates one canonical, undoable table structure edit at the main selection. */
export function createTableEditTransaction(
  state: EditorState,
  command: TableEditCommand,
  owner?: TableCellOwner,
): TransactionSpec | null {
  if (state.readOnly) return null;
  if (isTableSelectionDelete(command))
    return (
      prepareTableSelectionDeletion(state, command, owner)?.transaction ?? null
    );
  const main = state.selection.main;
  const target = tableEditPosition(
    command === "duplicateRow" && !owner && !main.empty
      ? state.update({
          selection: EditorSelection.cursor(main.head),
          filter: false,
        }).state
      : state,
    owner,
    isTableSortCommand(command) ||
      isTableAlignmentCommand(command) ||
      command === "formatTableSource",
  );
  if (!target || !tableCommandAvailable(target, command)) return null;
  if (isTableSortCommand(command)) return sortTableRows(state, target, command);
  if (command === "duplicateRow") {
    const line = state.doc.line(
      state.doc.lineAt(target.from).number + target.row + 2,
    );
    if (
      state.selection.ranges.length !== 1 ||
      main.from < line.from ||
      main.to > line.to
    )
      return null;
    const offset = line.length + 1;
    return {
      changes: { from: line.to, insert: Text.of(["", line.text]) },
      selection: EditorSelection.single(
        main.anchor + offset,
        main.head + offset,
      ),
      effects: recordLiteralSelection.of(),
      annotations: isolateHistory.of("full"),
      userEvent: "input.table.duplicateRow",
      scrollIntoView: true,
    };
  }
  if (isTableAlignmentCommand(command)) {
    // Change only the targeted delimiter cells, leaving authored padding,
    // dash counts and body cells intact.
    const line = state.doc.line(state.doc.lineAt(target.from).number + 1);
    const body = lineContentStart(state, line, syntaxTreeAt(state, target.to));
    const cells = parseTableRow(state.doc.sliceString(body, line.to));
    const { left, right } = tableAlignmentColumns(owner ?? target);
    if (
      !Number.isInteger(left) ||
      !Number.isInteger(right) ||
      left < 0 ||
      right >= cells.length
    )
      return null;
    const alignment = command.slice("align".length).toLowerCase();
    const prefix = alignment === "left" || alignment === "center" ? ":" : "";
    const suffix = alignment === "right" || alignment === "center" ? ":" : "";
    const replacements: { from: number; to: number; insert: string }[] = [];
    for (const cell of cells.slice(left, right + 1)) {
      if (alignmentFromDelimiter(cell.text) === null) return null;
      const insert = prefix + cell.text.replace(/^:|:$/gu, "") + suffix;
      if (insert !== cell.text)
        replacements.push({
          from: body + cell.from,
          to: body + cell.to,
          insert,
        });
    }
    if (!replacements.length) return {};
    const changes = state.changes(replacements);
    return {
      changes,
      selection: state.selection.map(changes),
      scrollIntoView: true,
      userEvent: `input.table.${command}`,
    };
  }
  const context = findTableContext(state, target);
  if (context === null) return null;
  if (command === "formatTableSource")
    return formatTableSourceTransaction(state, context);
  const table = mutableModel(context.model);
  let row = context.row;
  let column = Math.min(context.column, table.header.length - 1);
  const emptyRow = () => table.header.map(() => "");

  switch (command) {
    case "addRowBefore": {
      const insertion = row < 0 ? 0 : row;
      table.rows.splice(insertion, 0, emptyRow());
      row = insertion;
      break;
    }
    case "addRowAfter": {
      const insertion = row < 0 ? 0 : Math.min(row + 1, table.rows.length);
      table.rows.splice(insertion, 0, emptyRow());
      row = insertion;
      break;
    }
    case "deleteRow":
      table.rows.splice(row, 1);
      row = table.rows.length === 0 ? -1 : Math.min(row, table.rows.length - 1);
      break;
    case "moveRowUp":
      moveItem(table.rows, row, row - 1);
      row -= 1;
      break;
    case "moveRowDown":
      moveItem(table.rows, row, row + 1);
      row += 1;
      break;
    case "addColumnBefore":
    case "addColumnAfter": {
      const insertion =
        command === "addColumnBefore"
          ? column
          : Math.min(column + 1, table.header.length);
      table.header.splice(insertion, 0, "");
      table.alignments.splice(insertion, 0, "default");
      for (const bodyRow of table.rows) bodyRow.splice(insertion, 0, "");
      column = insertion;
      break;
    }
    case "deleteColumn":
      table.header.splice(column, 1);
      table.alignments.splice(column, 1);
      for (const bodyRow of table.rows) bodyRow.splice(column, 1);
      column = Math.min(column, table.header.length - 1);
      break;
    case "moveColumnLeft":
      moveItem(table.header, column, column - 1);
      moveItem(table.alignments, column, column - 1);
      for (const bodyRow of table.rows) moveItem(bodyRow, column, column - 1);
      column -= 1;
      break;
    case "moveColumnRight":
      moveItem(table.header, column, column + 1);
      moveItem(table.alignments, column, column + 1);
      for (const bodyRow of table.rows) moveItem(bodyRow, column, column + 1);
      column += 1;
      break;
  }

  const serialized = serializeTableSource(context.transport, table);
  const anchor =
    context.from + cellAnchor(serialized, row, column, context.transport);
  return {
    changes: {
      from: context.from,
      to: context.to,
      insert: serialized.replace(/\n/gu, state.lineBreak),
    },
    selection: EditorSelection.cursor(anchor),
    scrollIntoView: true,
    userEvent: `input.table.${command}`,
  };
}

export function runTableEdit(command: TableEditCommand) {
  return (
    view: {
      readonly state: EditorState;
      dispatch(spec: TransactionSpec): void;
      focus(): void;
    },
    position?: number,
  ): boolean => {
    const state =
      position === undefined
        ? view.state
        : view.state.update({ selection: { anchor: position }, filter: false })
            .state;
    const transaction = createTableEditTransaction(state, command);
    if (transaction === null) return false;
    view.dispatch({
      ...transaction,
      selection:
        transaction.selection ??
        (position === undefined ? undefined : state.selection),
      annotations: isolateHistory.of("full"),
      effects: recordLiteralSelection.of(),
    });
    view.focus();
    return true;
  };
}
