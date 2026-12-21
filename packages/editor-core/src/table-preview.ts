import {
  invertedEffects,
  isolateHistory,
  redo,
  undo,
} from "@codemirror/commands";
import { ensureSyntaxTree } from "@codemirror/language";
import {
  EditorSelection,
  EditorState,
  Facet,
  MapMode,
  StateEffect,
  StateField,
  type ChangeDesc,
  type Text,
} from "@codemirror/state";
import { EditorView, WidgetType } from "@codemirror/view";
import {
  defaultMarkdownProfile,
  renderMarkdownToSafeHtml,
  sanitizeRenderedMarkdown,
} from "@mdeditor/markdown";
import { editingMarkdownProfile } from "./editing-context.js";
import { prepareClipboardCopy } from "./clipboard-copy.js";
import { installPreviewCodeCopy } from "./code-copy.js";
import { sourceAtPoint } from "./preview-activation.js";
import {
  navigateMarkdownFootnote,
  restoreFootnoteCell,
} from "./footnote-navigation.js";
import {
  createAdjacentParagraphTransaction,
  createBlockBoundaryNavigation,
  getBlockBoundaryNeighbour,
} from "./block-editing.js";
import { isCellCaretAtVerticalEdge } from "./cell-caret.js";
import { recordLiteralSelection } from "./selection-history.js";
import {
  matchTableKeyboardShortcut,
  prepareTableKeyboardCommand,
  type TableKeyboardCommand,
} from "./table-keyboard.js";
import {
  createTableCellEdit,
  createTableEditTransaction,
  findTablePosition,
  createTableRangePaste,
  createTableSelectionClear,
  createTableReorder,
  normalizeTableCellInput,
  parseGfmTable,
  parseTableRow,
  readTableSource,
  tableCellRange,
  tableAlignmentFeedback,
  tableSelectionBounds,
  prepareTableSelectionDeletion,
  serializeGfmTable,
  type TableCellOwner,
  type TableAlignment,
  type TableContextMenuActions,
  type TableEditCommand,
  getTableEditAvailability,
  isTableSelectionDelete,
  isTableSortCommand,
} from "./table.js";
import {
  clipboardLinkPaste,
  clipboardTableMarkdown,
  copyMarkdownAsPlainText,
  htmlClipboardMarkdown,
  isPlainPasteShortcut,
  parseClipboardTable,
} from "./clipboard.js";
import {
  createMarkdownFormattingTransaction,
  type MarkdownFormatCommand,
} from "./formatting.js";
import {
  commitTypingComposition,
  typingTableInput,
  typingStyleComposition,
  typingStyleState,
} from "./typing-style.js";

export const requestTableResize = Facet.define<
  (() => void) | null,
  (() => void) | null
>({ combine: (values) => values[0] ?? null });

interface EditingCell extends TableCellOwner {
  readonly idle?: boolean;
}

function pastePlainTableSelection(
  view: EditorView,
  cell: EditingCell,
  value: string,
): boolean {
  const { top, bottom, left, right } = tableSelectionBounds(cell);
  const cells = Array.from({ length: bottom - top + 1 }, () =>
    Array.from({ length: right - left + 1 }, () => value),
  );
  const transaction = createTableRangePaste(
    view.state,
    cell.from,
    cell.to,
    top,
    left,
    cells,
    cell,
  );
  if (!transaction) return false;
  view.dispatch({ ...transaction, annotations: isolateHistory.of("full") });
  return true;
}

export const editPreviewCell = StateEffect.define<EditingCell | null>();
export const previewCellState = StateField.define<EditingCell | null>({
  create: () => null,
  update(value, transaction) {
    let explicitCell = false;
    if (value && transaction.docChanged)
      value = {
        ...value,
        from: transaction.changes.mapPos(value.from, -1),
        to: transaction.changes.mapPos(value.to, 1),
      };
    for (const effect of transaction.effects) {
      if (effect.is(editPreviewCell)) {
        value = effect.value;
        explicitCell = true;
      }
      if (effect.is(restoreFootnoteCell))
        value = tableCellAtPosition(
          transaction.state,
          transaction.newSelection.main.head,
        );
    }
    if (
      value &&
      transaction.selection &&
      (transaction.newSelection.main.from < value.from ||
        transaction.newSelection.main.to > value.to)
    ) {
      return null;
    }
    if (value && transaction.docChanged) {
      let transport = readTableSource(transaction.state, value.from, value.to);
      // A separate block inserted exactly at the old end must not become part
      // of the table. Keep editing the parsed table that owns the same start.
      if (!transport) {
        const tree = ensureSyntaxTree(
          transaction.state,
          Math.min(
            transaction.newDoc.length,
            transaction.newSelection.main.head + 1,
          ),
          50,
        );
        let node = tree?.resolve(transaction.newSelection.main.head, -1);
        while (node?.parent && node.name !== "Table") node = node.parent;
        if (
          node?.name === "Table" &&
          node.from === value.from &&
          transaction.newSelection.main.from >= node.from &&
          transaction.newSelection.main.to <= node.to
        ) {
          transport = readTableSource(transaction.state, node.from, node.to);
          if (transport) value = { ...value, to: node.to };
        }
      }
      if (!transport) return null;
      const model = transport.model;
      const line = transaction.newDoc.lineAt(
        transaction.newSelection.main.head,
      );
      const relativeLine =
        line.number - transaction.newDoc.lineAt(value.from).number;
      const row = Math.max(
        0,
        Math.min(model.rows.length, relativeLine === 0 ? 0 : relativeLine - 1),
      );
      let column = Math.min(value.column, model.header.length - 1);
      const body = transport.lines[relativeLine]?.body ?? line.from;
      const cells = parseTableRow(line.text.slice(body - line.from));
      for (
        let index = 0;
        index < Math.min(cells.length, model.header.length);
        index++
      ) {
        const range = cells[index]!;
        if (
          transaction.newSelection.main.head >= body + range.from &&
          transaction.newSelection.main.head <= body + range.to
        ) {
          column = index;
          break;
        }
      }
      value = {
        ...value,
        // An explicit target can be an implicit empty cell beyond a short
        // row's last pipe. Its source position also belongs to the preceding
        // real cell; do not infer a different column from that shared offset.
        row:
          value.selecting || explicitCell
            ? Math.min(value.row, model.rows.length)
            : row,
        column:
          value.selecting || explicitCell
            ? Math.min(value.column, model.header.length - 1)
            : column,
        anchorRow:
          value.anchorRow === undefined
            ? undefined
            : Math.min(value.anchorRow, model.rows.length),
        anchorColumn:
          value.anchorColumn === undefined
            ? undefined
            : Math.min(value.anchorColumn, model.header.length - 1),
      };
    }
    return value;
  },
});

// Omitted cells share a source offset. History must retain their logical
// coordinates, while resolving table bounds against the restored document.
interface CellCheckpoint extends Omit<EditingCell, "from" | "to"> {
  readonly anchor: number;
}
interface CellHistory {
  readonly target: CellCheckpoint;
  readonly previous: CellCheckpoint;
}
function checkpoint(cell: EditingCell): CellCheckpoint {
  const { row, column, anchorRow, anchorColumn, selecting, idle } = cell;
  return {
    row,
    column,
    anchorRow,
    anchorColumn,
    selecting,
    idle,
    anchor: cell.from,
  };
}
function mapCheckpoint(cell: CellCheckpoint, changes: ChangeDesc) {
  const anchor = changes.mapPos(cell.anchor, 1, MapMode.TrackAfter);
  return anchor === null ? null : { ...cell, anchor };
}
const restoreTableCellHistory = StateEffect.define<CellHistory>({
  map(value, changes) {
    const target = mapCheckpoint(value.target, changes);
    const previous = mapCheckpoint(value.previous, changes);
    return target && previous ? { target, previous } : undefined;
  },
});

/** Keep inverse metadata available even while the source layout is active. */
export const tablePreviewHistory = [
  EditorView.scrollHandler.of((view, range, options) => {
    const cell = view.state.field(previewCellState, false);
    const selection = view.state.selection.main;
    if (
      !cell ||
      (!range.empty && range.anchor !== selection.anchor) ||
      range.head !== selection.head ||
      range.from < cell.from ||
      range.to > cell.to ||
      options.x !== "nearest" ||
      options.y !== "nearest"
    )
      return false;
    const wrapper = [
      ...view.dom.querySelectorAll<HTMLElement>(".cm-md-table-preview"),
    ].find((element) => Number(element.dataset.mdTableFrom) === cell.from);
    const target =
      wrapper?.querySelector("table")?.rows[cell.row]?.cells[cell.column];
    if (!target) return false;
    // A replaced table maps source coordinates to the widget's edge. Scroll
    // the actual cell, including when the table itself exceeds the viewport.
    target.scrollIntoView({ block: "nearest", inline: "nearest" });
    return true;
  }),
  invertedEffects.of((transaction) => {
    const replay = transaction.effects.find((effect) =>
      effect.is(restoreTableCellHistory),
    );
    if (replay)
      return [
        restoreTableCellHistory.of({
          target: replay.value.previous,
          previous: replay.value.target,
        }),
      ];
    if (!transaction.docChanged) return [];
    const before = transaction.startState.field(previewCellState, false);
    if (!before) return [];
    const after = transaction.state.field(previewCellState, false);
    if (!after || before.from !== after.from) return [];
    let inside = true;
    transaction.changes.iterChangedRanges((from, to) => {
      if (from < before.from || to > before.to) inside = false;
    });
    return inside
      ? [
          restoreTableCellHistory.of({
            target: checkpoint(before),
            previous: checkpoint(after),
          }),
        ]
      : [];
  }),
  EditorState.transactionExtender.of((transaction) => {
    const replay = transaction.effects.find((effect) =>
      effect.is(restoreTableCellHistory),
    );
    if (
      !replay ||
      transaction.startState.field(previewCellState, false) === undefined
    )
      return null;
    const { anchor, ...coordinates } = replay.value.target;
    if (
      !Number.isInteger(anchor) ||
      anchor < 0 ||
      anchor >= transaction.newDoc.length
    )
      return null;
    const position = findTablePosition(
      transaction.state.update({
        selection: EditorSelection.cursor(anchor + 1),
      }).state,
    );
    if (
      !position ||
      position.from !== anchor ||
      coordinates.row < 0 ||
      coordinates.row > position.rowCount ||
      coordinates.column < 0 ||
      coordinates.column >= position.columnCount
    )
      return null;
    return {
      effects: editPreviewCell.of({
        ...coordinates,
        from: position.from,
        to: position.to,
      }),
    };
  }),
];

function tableCellAtPosition(
  state: EditorState,
  at: number,
): EditingCell | null {
  const tree = ensureSyntaxTree(state, at, 50);
  let node = tree?.resolve(at, -1);
  while (node?.parent && node.name !== "Table") node = node.parent;
  if (!node || node.name !== "Table") return null;
  const transport = readTableSource(state, node.from, node.to);
  if (!transport) return null;
  const line = state.doc.lineAt(at);
  const relative = line.number - state.doc.lineAt(node.from).number;
  if (relative === 1) return null;
  const body = transport.lines[relative]?.body ?? line.from;
  const column = parseTableRow(line.text.slice(body - line.from)).findIndex(
    (cell) => at >= body + cell.from && at <= body + cell.to,
  );
  const row = relative === 0 ? 0 : relative - 1;
  return column >= 0 &&
    column < transport.model.header.length &&
    row <= transport.model.rows.length
    ? { from: node.from, to: node.to, row, column }
    : null;
}

export function isTableCellEditing(state: EditorState, from: number): boolean {
  return state.field(previewCellState, false)?.from === from;
}

/** Use model cell ownership even after a shell menu takes focus. */
export function getPreviewTableClipboardTarget(state: EditorState) {
  const cell = state.field(previewCellState, false);
  if (!cell) return null;
  if (!cell.selecting) {
    if (state.selection.ranges.length > 1) return null;
    const range = state.selection.main.empty
      ? tableCellRange(state, cell.from, cell.to, cell.row, cell.column)
      : state.selection.main;
    return range ? { from: range.from, to: range.to, inlineTable: true } : null;
  }
  const model = readTableSource(state, cell.from, cell.to)?.model;
  if (!model) return null;
  const { top, bottom, left, right } = tableSelectionBounds(cell);
  const rows = [model.header, ...model.rows]
    .slice(top, bottom + 1)
    .map((row) => row.slice(left, right + 1));
  if (!rows.length || !rows[0]!.length) return null;
  return {
    markdown: serializeGfmTable({
      header: rows[0]!,
      alignments: model.alignments.slice(left, right + 1),
      rows: rows.slice(1),
    }),
  };
}

interface TableDrag {
  readonly kind: "row" | "column";
  readonly index: number;
  readonly handle: HTMLButtonElement;
  readonly doc: EditorState["doc"];
  target: HTMLTableCellElement | null;
  highlighted: HTMLElement[];
}

interface Controller {
  widget: TablePreviewWidget;
  disposeCopy: () => void;
  composing: boolean;
  compositionFirst: boolean;
  writing: boolean;
  disposed: boolean;
  dragging: TableDrag | null;
}

const tableDragType = "application/x-mdeditor-table-reorder";

function markTableDropTarget(
  drag: TableDrag,
  cell: HTMLTableCellElement | null,
) {
  if (cell === drag.target) return;
  for (const element of drag.highlighted)
    delete element.dataset.tableReorderTarget;
  drag.target = cell;
  drag.highlighted = [];
  if (!cell) return;
  const row = cell.parentElement as HTMLTableRowElement;
  drag.highlighted =
    drag.kind === "row"
      ? [row]
      : Array.from(cell.closest("table")?.rows ?? [], (row) =>
          row.cells.item(cell.cellIndex),
        ).filter((value) => value !== null);
  for (const element of drag.highlighted)
    element.dataset.tableReorderTarget = drag.kind;
}

function endTableDrag(controller: Controller) {
  const drag = controller.dragging;
  if (!drag) return;
  markTableDropTarget(drag, null);
  delete drag.handle.dataset.tableDragging;
  controller.dragging = null;
}

function tableDropTarget(
  view: EditorView,
  wrapper: HTMLElement,
  controller: Controller,
  event: DragEvent,
) {
  const drag = controller.dragging;
  if (
    !drag ||
    view.state.readOnly ||
    view.state.doc !== drag.doc ||
    controller.composing ||
    view.composing ||
    !event.dataTransfer?.types.includes(tableDragType) ||
    !(event.target instanceof Element)
  )
    return null;
  const cell = event.target.closest<HTMLTableCellElement>(
    "td[data-row], th[data-row]",
  );
  if (!cell || cell.closest(".cm-md-table-preview") !== wrapper) return null;
  const row = (cell.parentElement as HTMLTableRowElement).rowIndex;
  const destination = drag.kind === "row" ? row : cell.cellIndex;
  return destination === drag.index ||
    (drag.kind === "row" && destination === 0)
    ? null
    : { cell, destination };
}

const controllers = new WeakMap<HTMLElement, Controller>();
/** A cell's composition lifecycle may precede its first input transaction. */
export function isPreviewTableComposing(view: EditorView): boolean {
  return [
    ...view.dom.querySelectorAll<HTMLElement>(".cm-md-table-preview"),
  ].some((element) => controllers.get(element)?.composing === true);
}
interface InputRange {
  readonly from: number;
  readonly to: number;
  readonly missing: boolean;
  readonly doc: Text;
}

const inputRanges = new WeakMap<HTMLTextAreaElement, InputRange>();

function currentInputRange(
  view: EditorView,
  input: HTMLTextAreaElement,
): InputRange | null {
  const range = inputRanges.get(input);
  if (
    !range ||
    range.doc !== view.state.doc ||
    range.from < 0 ||
    range.to < range.from ||
    range.to > view.state.doc.length
  )
    return null;
  return range;
}

/** Capture a live cell's native caret before a shell edit takes ownership. */
export function syncPreviewCellSelection(view: EditorView): void {
  const input = view.dom.ownerDocument.activeElement;
  if (!(input instanceof HTMLTextAreaElement) || !view.dom.contains(input))
    return;
  const range = currentInputRange(view, input);
  if (!range || isPreviewTableComposing(view)) return;
  const from = Math.min(range.to, range.from + input.selectionStart);
  const to = Math.min(range.to, range.from + input.selectionEnd);
  const selection = EditorSelection.single(
    input.selectionDirection === "backward" ? to : from,
    input.selectionDirection === "backward" ? from : to,
  );
  if (!selection.eq(view.state.selection))
    view.dispatch({ selection, userEvent: "select.table.cell" });
}

export function pastePlainPreviewTableText(
  view: EditorView,
  value: string,
): boolean {
  const cell = view.state.field(previewCellState, false);
  if (!cell || view.state.readOnly || isPreviewTableComposing(view))
    return false;
  if (cell.selecting) return pastePlainTableSelection(view, cell, value);
  const input = view.root.activeElement;
  if (
    !(input instanceof HTMLTextAreaElement) ||
    !inputRanges.has(input) ||
    !view.dom.contains(input)
  )
    return false;
  input.setRangeText(value, input.selectionStart, input.selectionEnd, "end");
  input.dispatchEvent(
    new InputEvent("input", { inputType: "insertFromPaste", bubbles: true }),
  );
  return true;
}

export function clearPreviewTableSelection(view: EditorView): boolean {
  const cell = view.state.field(previewCellState, false);
  const typing = view.state.field(typingStyleState, false);
  if (
    !cell ||
    view.composing ||
    typing?.composing ||
    typing?.ending ||
    isPreviewTableComposing(view)
  )
    return false;
  const transaction = createTableSelectionClear(view.state, cell);
  if (!transaction) return false;
  if (transaction.changes)
    view.dispatch({
      ...transaction,
      effects: recordLiteralSelection.of(),
      annotations: isolateHistory.of("full"),
    });
  focusPreviewCell(view);
  return true;
}

function previewTableElement(view: EditorView, from: number) {
  return view.dom.querySelector<HTMLElement>(
    `.cm-md-table-preview[data-md-table-from="${from}"]`,
  );
}

function selectPreviewTableAxis(
  view: EditorView,
  hit: TableCellOwner,
  axis: "row" | "column",
  extend = false,
): boolean {
  const typing = view.state.field(typingStyleState, false);
  if (
    view.state.readOnly ||
    view.composing ||
    typing?.composing ||
    typing?.ending ||
    isPreviewTableComposing(view)
  )
    return false;
  const { from, to } = hit;
  const model = readTableSource(view.state, from, to)?.model;
  if (
    !model ||
    hit.row < 0 ||
    hit.row > model.rows.length ||
    hit.column < 0 ||
    hit.column >= model.header.length
  )
    return false;
  const active = view.state.field(previewCellState, false);
  const previous =
    extend && active?.selecting && active.from === from && active.to === to
      ? tableSelectionBounds(active)
      : null;
  const selectingRow = axis === "row";
  const lastColumn = model.header.length - 1;
  const lastRow = model.rows.length;
  const row = selectingRow ? hit.row : 0;
  const column = selectingRow ? 0 : hit.column;
  const anchorRow = selectingRow
    ? previous?.left === 0 && previous.right === lastColumn
      ? (active?.anchorRow ?? row)
      : row
    : lastRow;
  const anchorColumn = selectingRow
    ? lastColumn
    : previous?.top === 0 && previous.bottom === lastRow
      ? (active?.anchorColumn ?? column)
      : column;
  const head = tableCellRange(view.state, from, to, row, column);
  if (!head) return false;
  view.dispatch({
    effects: editPreviewCell.of({
      from,
      to,
      row,
      column,
      anchorRow,
      anchorColumn,
      selecting: true,
    }),
    selection: { anchor: head.from },
    userEvent: `select.table.${axis}`,
  });
  focusPreviewCell(view);
  return true;
}

export function previewTableSelectionElement(view: EditorView) {
  const cell = view.state.field(previewCellState, false);
  return cell?.selecting ? previewTableElement(view, cell.from) : null;
}

/** Keep shell commands focused on the cell that owns the source selection. */
export function focusPreviewCell(view: EditorView): boolean {
  const cell = view.state.field(previewCellState, false);
  if (!cell) return false;
  if (cell.idle || cell.selecting) {
    previewTableElement(view, cell.from)?.focus({ preventScroll: true });
    return true;
  }
  const input =
    view.dom.querySelector<HTMLTextAreaElement>(".cm-md-cell-input");
  const range = input ? currentInputRange(view, input) : null;
  if (!input || !range) return false;
  const selection = view.state.selection.main;
  input.focus({ preventScroll: true });
  input.setSelectionRange(
    Math.max(0, Math.min(input.value.length, selection.from - range.from)),
    Math.max(0, Math.min(input.value.length, selection.to - range.from)),
    selection.anchor > selection.head ? "backward" : "forward",
  );
  return true;
}

/** Route history keys from both a cell input and a rectangular table selection. */
export function runTableHistoryShortcut(
  view: EditorView,
  event: KeyboardEvent,
): boolean {
  const key = event.key.toLowerCase();
  if (
    event.defaultPrevented ||
    event.isComposing ||
    event.keyCode === 229 ||
    event.altKey ||
    view.composing ||
    view.state.readOnly ||
    view.state.field(typingStyleState, false)?.composing ||
    !(event.ctrlKey || event.metaKey) ||
    (key !== "z" && key !== "y")
  )
    return false;
  event.preventDefault();
  if (event.shiftKey || key === "y") redo(view);
  else undo(view);
  if (!focusPreviewCell(view)) view.focus();
  return true;
}

/** Use the same validated cell and transaction for shell and in-table controls. */
export function editPreviewTable(
  view: EditorView,
  command: TableEditCommand,
  origin?: { readonly cell: TableCellOwner; readonly position: number },
): boolean {
  const cell = origin?.cell ?? view.state.field(previewCellState, false);
  if (
    !cell ||
    view.composing ||
    view.state.field(typingStyleState, false)?.composing
  )
    return false;
  const state = origin
    ? view.state.update({
        selection: { anchor: origin.position },
        filter: false,
      }).state
    : view.state;
  const batchDeletion = isTableSelectionDelete(command);
  const deletion = batchDeletion
    ? prepareTableSelectionDeletion(state, command, cell)
    : null;
  const transaction = batchDeletion
    ? deletion?.transaction
    : createTableEditTransaction(state, command, cell);
  if (!transaction) return false;
  const updated = state.update(transaction);
  const sorting = isTableSortCommand(command);
  const sameCellCoordinates =
    command.startsWith("align") || command === "formatTableSource";
  const target =
    sorting || sameCellCoordinates || deletion
      ? null
      : findTablePosition(updated.state);
  const from = updated.changes.mapPos(cell.from, -1);
  const sortedRow = sorting
    ? Math.max(
        0,
        updated.newDoc.lineAt(updated.newSelection.main.head).number -
          updated.newDoc.lineAt(from).number -
          1,
      )
    : undefined;
  view.dispatch({
    ...transaction,
    selection: transaction.selection ?? (origin ? state.selection : undefined),
    annotations: isolateHistory.of("full"),
    effects: [
      recordLiteralSelection.of(),
      editPreviewCell.of({
        ...(sameCellCoordinates ? cell : {}),
        from,
        to: updated.changes.mapPos(cell.to, 1),
        row:
          deletion?.row ??
          sortedRow ??
          (target
            ? target.row + 1
            : cell.row + (command === "duplicateRow" ? 1 : 0)),
        column: deletion?.column ?? target?.column ?? cell.column,
      }),
    ],
  });
  focusPreviewCell(view);
  return true;
}

export function previewTableContextMenu(
  view: EditorView,
  target: Element,
  pointer: boolean,
): TableContextMenuActions | null {
  const wrapper = target.closest<HTMLElement>(".cm-md-table-preview");
  const controller = wrapper ? controllers.get(wrapper) : undefined;
  if (
    !controller ||
    controller.composing ||
    controller.dragging ||
    view.state.readOnly ||
    target.closest("button, select, a, img") ||
    (pointer &&
      target instanceof HTMLTextAreaElement &&
      target.selectionStart !== target.selectionEnd)
  )
    return null;
  const widget = controller.widget;
  const active = widget.cell;
  const hit =
    target.closest<HTMLTableCellElement>("td[data-row], th[data-row]") ??
    (!pointer && target === wrapper && !active
      ? wrapper.querySelector<HTMLTableCellElement>("th[data-row]")
      : null);
  if (!hit && (target !== wrapper || pointer || !active)) return null;
  syncPreviewCellSelection(view);
  const row = hit
    ? (hit.parentElement as HTMLTableRowElement).rowIndex
    : active!.row;
  const column = hit ? hit.cellIndex : active!.column;
  const sameCell = active?.row === row && active.column === column;
  const cell = { from: widget.from, to: widget.to, row, column };
  const range = tableCellRange(view.state, cell.from, cell.to, row, column);
  if (!range) return null;
  const state = sameCell
    ? view.state
    : view.state.update({ selection: { anchor: range.from }, filter: false })
        .state;
  const selection = active ? tableSelectionBounds(active) : null;
  const withinSelection =
    selection &&
    row >= selection.top &&
    row <= selection.bottom &&
    column >= selection.left &&
    column <= selection.right;
  const selected = withinSelection && active?.selecting;
  const element = (row: number, column: number) =>
    wrapper?.querySelector<HTMLElement>(
      `[data-row="${row}"][data-column="${column}"]`,
    );
  const corner = selected
    ? element(selection.top, selection.left)?.getBoundingClientRect()
    : undefined;
  const opposite = selected
    ? element(selection.bottom, selection.right)?.getBoundingClientRect()
    : undefined;
  return {
    availability: {
      ...(selected ? getTableEditAvailability(view.state, active) : {}),
      ...getTableEditAvailability(state, cell),
    },
    cellElement: hit ?? element(row, column) ?? undefined,
    selectionRect:
      corner && opposite
        ? new DOMRect(
            corner.left,
            corner.top,
            opposite.right - corner.left,
            opposite.bottom - corner.top,
          )
        : undefined,
    clearSelection: selected
      ? () => clearPreviewTableSelection(view)
      : undefined,
    selectAxis: (axis) => selectPreviewTableAxis(view, cell, axis),
    keyboardTrigger:
      !pointer && target instanceof HTMLElement ? target : undefined,
    run: (command) =>
      editPreviewTable(
        view,
        command,
        sameCell ||
          (withinSelection &&
            (command.startsWith("align") || isTableSelectionDelete(command)))
          ? undefined
          : { cell, position: range.from },
      ),
  };
}

/** Route table-owned keys through the same planner in source and preview cells. */
export function runTableKeyboardShortcut(
  view: EditorView,
  event: KeyboardEvent,
  preview = false,
): boolean {
  const command = matchTableKeyboardShortcut(event);
  if (
    !command ||
    event.isComposing ||
    event.keyCode === 229 ||
    view.composing ||
    view.state.field(typingStyleState, false)?.composing
  )
    return false;
  if (event.repeat) {
    if (
      !prepareTableKeyboardCommand(
        view.state,
        command,
        preview
          ? (view.state.field(previewCellState, false) ?? undefined)
          : undefined,
      )
    )
      return false;
  } else if (!applyTableKeyboardCommand(view, command, preview)) return false;
  event.preventDefault();
  return true;
}

/** Reuse table selection and preview ownership for toolbar/palette commands. */
export function selectTableContext(
  view: EditorView,
  kind: "line" | "scope",
): boolean {
  return applyTableKeyboardCommand(
    view,
    kind === "line" ? "selectRow" : "selectCell",
    true,
  );
}

function applyTableKeyboardCommand(
  view: EditorView,
  command: TableKeyboardCommand,
  preview = false,
): boolean {
  const cell = preview ? view.state.field(previewCellState, false) : null;
  const plan = prepareTableKeyboardCommand(
    view.state,
    command,
    cell ?? undefined,
  );
  if (!plan) return false;
  if (cell && command === "selectRow") {
    view.dispatch({
      effects: editPreviewCell.of({
        from: plan.from,
        to: plan.to,
        row: plan.row,
        column: 0,
        anchorRow: plan.row,
        anchorColumn: plan.columnCount - 1,
        selecting: true,
      }),
      selection: {
        anchor: tableCellRange(view.state, plan.from, plan.to, plan.row, 0)!
          .from,
      },
      userEvent: "select.table.row",
    });
    focusPreviewCell(view);
  } else if (cell && command === "selectCell") {
    view.dispatch({
      ...plan.transaction,
      effects: editPreviewCell.of({
        from: plan.from,
        to: plan.to,
        row: plan.row,
        column: plan.column,
      }),
    });
    focusPreviewCell(view);
  } else if (plan.transaction.changes || plan.transaction.selection) {
    if (cell && command === "deleteRow") {
      const changes = view.state.changes(plan.transaction.changes ?? []);
      view.dispatch({
        ...plan.transaction,
        effects: [
          recordLiteralSelection.of(),
          editPreviewCell.of({
            from: changes.mapPos(cell.from, -1),
            to: changes.mapPos(cell.to, 1),
            row: cell.row,
            column: cell.column,
          }),
        ],
      });
      focusPreviewCell(view);
    } else view.dispatch(plan.transaction);
  }
  return true;
}

export class TablePreviewWidget extends WidgetType {
  constructor(
    readonly from: number,
    readonly to: number,
    readonly source: string,
    readonly cell: EditingCell | null,
  ) {
    super();
  }

  override eq(other: TablePreviewWidget): boolean {
    return (
      other.from === this.from &&
      other.to === this.to &&
      other.source === this.source &&
      other.cell?.row === this.cell?.row &&
      other.cell?.column === this.cell?.column &&
      other.cell?.selecting === this.cell?.selecting &&
      other.cell?.idle === this.cell?.idle &&
      other.cell?.anchorRow === this.cell?.anchorRow &&
      other.cell?.anchorColumn === this.cell?.anchorColumn
    );
  }

  override get estimatedHeight(): number {
    return 120;
  }

  override toDOM(view: EditorView): HTMLElement {
    const wrapper = document.createElement("span");
    wrapper.className = "cm-md-table-preview";
    wrapper.dataset.mdTablePreview = "true";
    wrapper.contentEditable = "false";
    wrapper.tabIndex = 0;
    wrapper.setAttribute("role", "group");
    wrapper.setAttribute("aria-label", "Markdown 表格");
    const controller: Controller = {
      widget: this,
      disposeCopy: () => {},
      composing: false,
      compositionFirst: false,
      writing: false,
      disposed: false,
      dragging: null,
    };
    controllers.set(wrapper, controller);
    wrapper.addEventListener("dragover", (event) => {
      const drag = controller.dragging;
      if (!drag) return;
      const target = tableDropTarget(view, wrapper, controller, event);
      markTableDropTarget(drag, target?.cell ?? null);
      if (!target) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
    });
    wrapper.addEventListener("dragleave", (event) => {
      if (
        controller.dragging &&
        !(
          event.relatedTarget instanceof Node &&
          wrapper.contains(event.relatedTarget)
        )
      )
        markTableDropTarget(controller.dragging, null);
    });
    wrapper.addEventListener("drop", (event) => {
      const drag = controller.dragging;
      if (!drag) return;
      const target = tableDropTarget(view, wrapper, controller, event);
      endTableDrag(controller);
      if (!target) return;
      event.preventDefault();
      event.stopPropagation();
      const { from, to } = controller.widget;
      const transaction = createTableReorder(
        view.state,
        from,
        to,
        drag.kind,
        drag.index,
        target.destination,
      );
      if (!transaction) return;
      const { changes } = view.state.update(transaction);
      view.dispatch({
        ...transaction,
        effects: editPreviewCell.of({
          from: changes.mapPos(from, -1),
          to: changes.mapPos(to, 1),
          row: drag.kind === "row" ? target.destination : 0,
          column: drag.kind === "column" ? target.destination : 0,
        }),
        annotations: isolateHistory.of("full"),
      });
      focusPreviewCell(view);
    });
    const toolbar = document.createElement("span");
    toolbar.className = "cm-md-table-tools";
    const sourceButton = document.createElement("button");
    sourceButton.type = "button";
    sourceButton.textContent = "源码";
    sourceButton.setAttribute("aria-label", "编辑表格源码");
    sourceButton.addEventListener("click", () => {
      const { from, to, cell } = controller.widget;
      const target = cell
        ? tableCellRange(view.state, from, to, cell.row, cell.column)
        : null;
      view.dispatch({
        effects: editPreviewCell.of(null),
        selection: { anchor: target?.from ?? Math.min(from + 1, to) },
        scrollIntoView: true,
        userEvent: "select.preview-source",
      });
      view.focus();
    });
    toolbar.append(sourceButton);
    for (const direction of [-1, 1] as const) {
      const paragraph = document.createElement("button");
      paragraph.type = "button";
      paragraph.textContent = direction < 0 ? "前段" : "后段";
      paragraph.dataset.mdAdjacentParagraph = String(direction);
      paragraph.setAttribute(
        "aria-label",
        direction < 0 ? "表格前插入段落" : "表格后插入段落",
      );
      paragraph.title = paragraph.getAttribute("aria-label")!;
      paragraph.addEventListener("click", () => {
        if (controller.composing || view.composing) return;
        const { from, to } = controller.widget;
        const transaction = createAdjacentParagraphTransaction(
          view.state,
          from,
          to,
          direction,
        );
        if (!transaction) return;
        view.dispatch({ ...transaction, effects: editPreviewCell.of(null) });
        view.focus();
      });
      toolbar.append(paragraph);
    }
    let plainPaste = false;
    wrapper.addEventListener("keydown", (event) => {
      plainPaste = isPlainPasteShortcut(event);
      if (
        event.isComposing ||
        event.keyCode === 229 ||
        controller.composing ||
        view.composing
      )
        return;
      if (
        (event.target === wrapper ||
          (event.target instanceof HTMLElement &&
            event.target.matches("td, th"))) &&
        runTableHistoryShortcut(view, event)
      ) {
        event.stopPropagation();
        return;
      }
      if (
        (event.target === wrapper ||
          (event.target instanceof HTMLElement &&
            event.target.matches("td, th"))) &&
        runTableKeyboardShortcut(view, event, true)
      ) {
        event.stopPropagation();
        return;
      }
      if (
        event.target === wrapper &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !event.shiftKey &&
        ["ArrowUp", "ArrowDown"].includes(event.key)
      ) {
        if (
          this.leaveTable(view, controller, event.key === "ArrowUp" ? -1 : 1)
        ) {
          event.preventDefault();
          event.stopPropagation();
        }
        return;
      }
      if (
        event.target === wrapper &&
        (event.key === "Enter" || event.key === "F2")
      ) {
        event.preventDefault();
        event.stopPropagation();
        sourceButton.click();
      }
    });
    const action = document.createElement("select");
    action.setAttribute("aria-label", "表格行列操作");
    for (const [value, label] of [
      ["", "行列操作…"],
      ["selectCell", "选中单元格（Ctrl/⌘ E）"],
      ["selectRow", "选中当前行（Ctrl/⌘ L）"],
      ["selectColumn", "选中当前列"],
      ["addRowBefore", "上方插入行"],
      ["addRowAfter", "下方插入行"],
      ["deleteRow", "删除行"],
      ["deleteSelectedRows", "删除所选行"],
      ["moveRowUp", "上移行"],
      ["moveRowDown", "下移行"],
      ["duplicateRow", "复制数据行到下方"],
      ["addColumnBefore", "左侧插入列"],
      ["addColumnAfter", "右侧插入列"],
      ["deleteColumn", "删除列"],
      ["deleteSelectedColumns", "删除所选列"],
      ["moveColumnLeft", "左移列"],
      ["moveColumnRight", "右移列"],
      ["sortColumnAscending", "按当前列升序"],
      ["sortColumnDescending", "按当前列降序"],
      ["formatTableSource", "整理表格源码"],
    ]) {
      const option = document.createElement("option");
      option.value = value!;
      option.textContent = label!;
      action.append(option);
    }
    action.addEventListener("change", () => {
      const command = action.value as
        TableEditCommand | TableKeyboardCommand | "selectColumn";
      action.value = "";
      if (view.state.readOnly || controller.composing || view.composing) return;
      if (command === "selectCell" || command === "selectRow") {
        applyTableKeyboardCommand(view, command, true);
        return;
      }
      if (command === "selectColumn") {
        const cell = controller.widget.cell;
        if (cell) selectPreviewTableAxis(view, cell, "column");
        return;
      }
      if (!controller.widget.cell || !command) return;
      editPreviewTable(view, command);
      queueMicrotask(() =>
        wrapper
          .querySelector<HTMLTextAreaElement>("textarea")
          ?.focus({ preventScroll: true }),
      );
    });
    toolbar.append(action);
    const resize = document.createElement("button");
    resize.type = "button";
    resize.textContent = "调整尺寸";
    resize.dataset.mdTableResize = "true";
    resize.setAttribute("aria-label", "调整表格行列尺寸");
    resize.addEventListener("mousedown", (event) => event.preventDefault());
    resize.addEventListener("click", () => {
      if (
        view.state.readOnly ||
        controller.composing ||
        view.composing ||
        !controller.widget.cell
      )
        return;
      view.state.facet(requestTableResize)?.();
    });
    toolbar.append(resize);
    const alignmentGroup = document.createElement("span");
    alignmentGroup.className = "cm-md-table-alignment";
    alignmentGroup.setAttribute("role", "group");
    alignmentGroup.setAttribute("aria-label", "当前列对齐");
    const alignmentLabel = document.createElement("span");
    alignmentLabel.className = "cm-md-table-alignment-label";
    alignmentLabel.textContent = "列对齐";
    alignmentGroup.append(alignmentLabel);
    for (const [alignment, label, command] of [
      ["default", "默认", "alignDefault"],
      ["left", "左对齐", "alignLeft"],
      ["center", "居中", "alignCenter"],
      ["right", "右对齐", "alignRight"],
    ] as const) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = label;
      button.dataset.tableAlignment = alignment;
      button.addEventListener("mousedown", (event) => event.preventDefault());
      button.addEventListener("click", () => {
        if (view.state.readOnly || controller.composing || view.composing)
          return;
        if (!controller.widget.cell) return;
        editPreviewTable(view, command);
        queueMicrotask(() => {
          const input = wrapper.querySelector<HTMLTextAreaElement>("textarea");
          if (!input || !input.isConnected || controller.disposed) return;
          input.focus({ preventScroll: true });
          const range = currentInputRange(view, input);
          const selection = view.state.selection.main;
          if (range)
            input.setSelectionRange(
              Math.max(
                0,
                Math.min(input.value.length, selection.from - range.from),
              ),
              Math.max(
                0,
                Math.min(input.value.length, selection.to - range.from),
              ),
              selection.anchor > selection.head ? "backward" : "forward",
            );
        });
      });
      alignmentGroup.append(button);
    }
    toolbar.append(alignmentGroup);
    const selected = document.createElement("span");
    selected.className = "cm-md-table-selection-status";
    selected.setAttribute("role", "status");
    toolbar.append(selected);
    const clear = document.createElement("button");
    clear.type = "button";
    clear.textContent = "清空所选";
    clear.setAttribute("aria-label", "清空所选单元格");
    clear.className = "cm-md-table-clear";
    clear.addEventListener("click", () => clearPreviewTableSelection(view));
    toolbar.append(clear);
    const copyRange = (event: ClipboardEvent) => {
      const widget = controller.widget;
      const bounds = widget.selectionBounds();
      const cut = event.type === "cut";
      if (
        !bounds ||
        !widget.cell?.selecting ||
        !event.clipboardData ||
        controller.composing ||
        view.composing ||
        (cut && view.state.readOnly)
      )
        return;
      const model = readTableSource(view.state, widget.from, widget.to)?.model;
      if (!model) return;
      const rows = [model.header, ...model.rows]
        .slice(bounds.top, bounds.bottom + 1)
        .map((row) => row.slice(bounds.left, bounds.right + 1));
      const markdown = serializeGfmTable({
        header: rows[0]!,
        alignments: model.alignments.slice(bounds.left, bounds.right + 1),
        rows: rows.slice(1),
      });
      const html = renderMarkdownToSafeHtml(markdown);
      const plainRows = wrapper.querySelector("table")?.rows;
      const plain = rows
        .map((row, index) =>
          row
            .map((_value, column) => {
              const value =
                plainRows?.[bounds.top + index]?.cells[
                  bounds.left + column
                ]?.getAttribute("aria-label") ?? "";
              return /[\t\n"]/u.test(value)
                ? `"${value.replace(/"/gu, '""')}"`
                : value;
            })
            .join("\t"),
        )
        .join("\n");
      const markdownPlain = view.state.facet(copyMarkdownAsPlainText);
      event.clipboardData.setData(
        "text/plain",
        markdownPlain ? markdown : plain,
      );
      if (markdownPlain)
        event.clipboardData.setData(
          "application/x-mdeditor-markdown",
          markdown,
        );
      event.clipboardData.setData("text/html", html);
      event.preventDefault();
      event.stopPropagation();
      if (cut) clearPreviewTableSelection(view);
    };
    wrapper.addEventListener("copy", copyRange);
    wrapper.addEventListener("cut", copyRange);
    wrapper.addEventListener("paste", (event) => {
      const forcePlain = plainPaste;
      plainPaste = false;
      const widget = controller.widget;
      const bounds = widget.selectionBounds();
      if (
        !widget.cell?.selecting ||
        !bounds ||
        !event.clipboardData ||
        view.state.readOnly
      )
        return;
      const plain = event.clipboardData.getData("text/plain");
      if (forcePlain) {
        if (
          plain !== "" &&
          pastePlainTableSelection(view, widget.cell, plain)
        ) {
          event.preventDefault();
          event.stopPropagation();
        }
        return;
      }
      const tsv = parseClipboardTable(plain, true);
      const markdown =
        htmlClipboardMarkdown(
          event.clipboardData.getData("text/html"),
          wrapper.ownerDocument,
        ) ?? (tsv ? clipboardTableMarkdown(tsv) : null);
      const parsed = markdown ? parseGfmTable(markdown) : null;
      const cells = parsed
        ? [parsed.header, ...parsed.rows]
        : Array.from({ length: bounds.bottom - bounds.top + 1 }, () =>
            Array.from({ length: bounds.right - bounds.left + 1 }, () => plain),
          );
      if (!plain && !parsed) return;
      const transaction = createTableRangePaste(
        view.state,
        widget.from,
        widget.to,
        bounds.top,
        bounds.left,
        cells,
        widget.cell,
      );
      if (!transaction) return;
      event.preventDefault();
      event.stopPropagation();
      view.dispatch({ ...transaction, annotations: isolateHistory.of("full") });
    });
    const body = document.createElement("span");
    body.className = "cm-md-table-body";
    wrapper.append(toolbar, body);
    this.render(wrapper, view, controller);
    return wrapper;
  }

  override updateDOM(dom: HTMLElement, view: EditorView): boolean {
    const controller = controllers.get(dom);
    if (!controller) return false;
    if (controller.dragging && controller.dragging.doc !== view.state.doc)
      endTableDrag(controller);
    controller.widget = this;
    if (!controller.composing) this.render(dom, view, controller);
    else dom.dataset.mdSourceBlock = this.source;
    return true;
  }

  private render(dom: HTMLElement, view: EditorView, controller: Controller) {
    dom.dataset.mdSourceBlock = this.source;
    dom.dataset.mdTableFrom = String(this.from);
    dom
      .querySelectorAll<HTMLButtonElement>("[data-md-adjacent-paragraph]")
      .forEach((button) => {
        button.disabled = view.state.readOnly;
      });
    const body = dom.querySelector<HTMLElement>(".cm-md-table-body")!;
    const action = dom.querySelector("select")!;
    action.disabled = view.state.readOnly || !this.cell;
    const bounds = this.selectionBounds();
    const status = dom.querySelector<HTMLElement>(
      ".cm-md-table-selection-status",
    )!;
    status.hidden = !this.cell?.selecting;
    status.textContent =
      this.cell?.selecting && bounds
        ? `已选 ${bounds.bottom - bounds.top + 1} 行 × ${bounds.right - bounds.left + 1} 列`
        : "";
    const clear = dom.querySelector<HTMLButtonElement>(".cm-md-table-clear")!;
    clear.hidden = !this.cell?.selecting;
    clear.disabled = view.state.readOnly;
    const oldInput = body.querySelector<HTMLTextAreaElement>("textarea");
    const oldRow = oldInput?.dataset.row;
    const oldColumn = oldInput?.dataset.column;
    const reuse =
      oldInput &&
      !this.cell?.idle &&
      !this.cell?.selecting &&
      oldRow === String(this.cell?.row) &&
      oldColumn === String(this.cell?.column);
    // Preserve the native input DOM during typing and composition. The value
    // itself is always derived from the current Markdown transaction state.
    const keepFocus = oldInput === dom.ownerDocument.activeElement;
    const safe = document.createElement("span");
    const transport = readTableSource(view.state, this.from, this.to);
    const resize = dom.querySelector<HTMLButtonElement>(
      "[data-md-table-resize]",
    )!;
    resize.disabled =
      view.state.readOnly ||
      !this.cell ||
      !transport ||
      view.state.facet(requestTableResize) === null;
    resize.title = view.state.readOnly
      ? "当前文档只读"
      : !this.cell
        ? "先选择一个单元格"
        : "一次调整当前表格的行数和列数";
    const activeCell =
      this.cell && transport
        ? tableCellRange(
            view.state,
            this.from,
            this.to,
            this.cell.row,
            this.cell.column,
          )
        : null;
    const availability =
      activeCell && !view.state.readOnly
        ? getTableEditAvailability(view.state, this.cell ?? undefined)
        : {};
    for (const option of action.options) {
      if (!option.value) continue;
      const command = option.value as
        TableEditCommand | TableKeyboardCommand | "selectColumn";
      if (
        command === "selectCell" ||
        command === "selectRow" ||
        command === "selectColumn"
      ) {
        option.disabled = !this.cell;
      } else {
        const available = availability[command];
        option.hidden =
          isTableSelectionDelete(command) && available === undefined;
        option.disabled = !available;
      }
    }
    const alignmentGroup = dom.querySelector<HTMLElement>(
      ".cm-md-table-alignment",
    )!;
    const feedback = this.cell
      ? tableAlignmentFeedback(transport?.model.alignments ?? [], this.cell)
      : undefined;
    const count = feedback?.columnCount ?? 0;
    const multipleColumns = count > 1;
    const scope = multipleColumns ? "所选列" : "当前列";
    alignmentGroup.setAttribute("aria-label", `${scope}对齐`);
    alignmentGroup.querySelector(".cm-md-table-alignment-label")!.textContent =
      multipleColumns ? `对齐 ${count} 列` : "列对齐";
    for (const button of alignmentGroup.querySelectorAll<HTMLButtonElement>(
      "[data-table-alignment]",
    )) {
      const alignment = button.dataset.tableAlignment as TableAlignment;
      const label = `${scope}${button.textContent}${alignment === "default" || alignment === "center" ? "对齐" : ""}`;
      button.setAttribute("aria-label", label);
      button.disabled = view.state.readOnly || !this.cell || !transport;
      button.setAttribute(
        "aria-pressed",
        String(feedback?.pressed[alignment] ?? false),
      );
      button.title = view.state.readOnly
        ? "当前文档只读"
        : !this.cell
          ? "先选择一个单元格"
          : label;
    }
    safe.innerHTML = renderMarkdownToSafeHtml(
      transport?.source ?? this.source,
      window,
      defaultMarkdownProfile,
      true,
    );
    const freshTable = safe.querySelector("table");
    if (!freshTable || !transport) {
      controller.disposeCopy();
      body.replaceChildren(...safe.childNodes);
      action.disabled = true;
      controller.disposeCopy = installPreviewCodeCopy(dom);
      return;
    }
    const oldTable = body.querySelector("table");
    const sameShape =
      oldTable &&
      oldTable.rows.length === freshTable.rows.length &&
      [...freshTable.rows].every(
        (row, index) => row.cells.length === oldTable.rows[index]?.cells.length,
      );
    controller.disposeCopy();
    if (sameShape) {
      [...freshTable.rows].forEach((row, rowIndex) => {
        [...row.cells].forEach((freshCell, column) => {
          const oldCell = oldTable.rows[rowIndex]!.cells[column]!;
          if (!(
            reuse &&
            rowIndex === this.cell?.row &&
            column === this.cell.column
          ))
            oldCell.innerHTML = freshCell.innerHTML;
          const align = freshCell.getAttribute("align");
          if (align) oldCell.setAttribute("align", align);
          else oldCell.removeAttribute("align");
        });
      });
    } else body.replaceChildren(freshTable);
    const table = body.querySelector("table")!;
    [...table.rows].forEach((row, rowIndex) =>
      [...row.cells].forEach((td, column) => {
        td.setAttribute(
          "aria-label",
          freshTable.rows[rowIndex]?.cells[column]?.textContent ?? "",
        );
        td.dataset.selected = String(
          Boolean(
            this.cell?.selecting &&
            bounds &&
            rowIndex >= bounds.top &&
            rowIndex <= bounds.bottom &&
            column >= bounds.left &&
            column <= bounds.right,
          ),
        );
        td.tabIndex =
          !view.state.readOnly &&
          rowIndex === (this.cell?.row ?? 0) &&
          column === (this.cell?.column ?? 0)
            ? 0
            : -1;
        td.dataset.row = String(rowIndex);
        td.dataset.column = String(column);
        td.title =
          "点击编辑单元格；右键或 Shift+F10 打开表格操作；Ctrl/⌘ E 选中单元格，Ctrl/⌘ L 选中行；Tab 切换，Esc 完成";
        td.onclick = (event) => {
          if (
            (event.target as Element).closest("textarea, button") ||
            view.state.readOnly
          )
            return;
          event.preventDefault();
          event.stopPropagation();
          if ((event as MouseEvent).shiftKey)
            this.selectRange(view, controller, rowIndex, column, td);
          else
            this.selectCell(view, controller, rowIndex, column, {
              element: td,
              event,
            });
        };
        td.onkeydown = (event) => {
          if (event.target !== td || view.state.readOnly) return;
          if (event.key === "Escape" && this.cell?.selecting) {
            event.preventDefault();
            event.stopPropagation();
            view.dispatch({
              effects: editPreviewCell.of({
                ...this.cell,
                idle: true,
                selecting: false,
              }),
            });
            dom.focus({ preventScroll: true });
            return;
          }
          if (
            event.shiftKey &&
            ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(
              event.key,
            )
          ) {
            event.preventDefault();
            event.stopPropagation();
            const nextRow = Math.max(
              0,
              Math.min(
                table.rows.length - 1,
                rowIndex +
                  (event.key === "ArrowUp"
                    ? -1
                    : event.key === "ArrowDown"
                      ? 1
                      : 0),
              ),
            );
            const nextColumn = Math.max(
              0,
              Math.min(
                row.cells.length - 1,
                column +
                  (event.key === "ArrowLeft"
                    ? -1
                    : event.key === "ArrowRight"
                      ? 1
                      : 0),
              ),
            );
            this.selectRange(
              view,
              controller,
              nextRow,
              nextColumn,
              table.rows[nextRow]!.cells[nextColumn]!,
              { row: rowIndex, column },
            );
            return;
          }
          if (
            event.key === "Enter" ||
            event.key === "F2" ||
            event.key === " "
          ) {
            event.preventDefault();
            event.stopPropagation();
            this.selectCell(view, controller, rowIndex, column);
          }
        };
        td.querySelector(".cm-md-table-move")?.remove();
        if (rowIndex === 0 || column === 0) {
          const move = document.createElement("button");
          move.type = "button";
          move.className = "cm-md-table-move";
          move.textContent = rowIndex === 0 ? "↔" : "↕";
          move.setAttribute(
            "aria-label",
            rowIndex === 0
              ? `拖动第 ${column + 1} 列`
              : `拖动第 ${rowIndex} 行`,
          );
          const axis = rowIndex === 0 ? "column" : "row";
          move.title =
            rowIndex === 0
              ? "单击选中整列，Shift 单击选中多列，拖动调整列顺序"
              : "单击选中整行，Shift 单击选中多行，拖动调整行顺序";
          move.setAttribute("aria-description", move.title);
          move.draggable = !view.state.readOnly;
          move.tabIndex = -1;
          move.disabled = view.state.readOnly;
          move.addEventListener("click", (event) => {
            event.stopPropagation();
            if (controller.dragging) return;
            const { from, to } = controller.widget;
            selectPreviewTableAxis(
              view,
              { from, to, row: rowIndex, column },
              axis,
              event.shiftKey,
            );
          });
          move.addEventListener("dragstart", (event) => {
            if (
              !event.dataTransfer ||
              view.state.readOnly ||
              view.composing ||
              controller.composing
            ) {
              event.preventDefault();
              return;
            }
            endTableDrag(controller);
            const kind = axis;
            controller.dragging = {
              kind,
              index: rowIndex === 0 ? column : rowIndex,
              handle: move,
              doc: view.state.doc,
              target: null,
              highlighted: [],
            };
            move.dataset.tableDragging = "true";
            event.dataTransfer.setData(tableDragType, kind);
            event.dataTransfer.effectAllowed = "move";
            event.stopPropagation();
          });
          move.addEventListener("dragend", () => {
            if (controller.dragging?.handle === move) endTableDrag(controller);
          });
          td.append(move);
        }
      }),
    );
    if (this.cell && !this.cell.selecting && !this.cell.idle) {
      const td = table.rows[this.cell.row]?.cells[this.cell.column];
      const target = tableCellRange(
        view.state,
        this.from,
        this.to,
        this.cell.row,
        this.cell.column,
      );
      if (td && target) {
        const input =
          reuse && oldInput && td.contains(oldInput)
            ? oldInput
            : this.createInput(view, dom, controller);
        input.dataset.row = String(this.cell.row);
        input.dataset.column = String(this.cell.column);
        input.setAttribute(
          "aria-label",
          `表格第 ${this.cell.row + 1} 行第 ${this.cell.column + 1} 列`,
        );
        input.readOnly = view.state.readOnly;
        if (!controller.writing) {
          if (input.value !== target.text) input.value = target.text;
          inputRanges.set(input, {
            from: target.from,
            to: target.to,
            missing: target.missing,
            doc: view.state.doc,
          });
        }
        if (!td.contains(input)) {
          const move = td.querySelector(".cm-md-table-move");
          td.replaceChildren(...(move ? [move, input] : [input]));
        }
        input.style.height = "auto";
        input.style.height = `${Math.max(28, input.scrollHeight)}px`;
        queueMicrotask(() => {
          if (controller.disposed || !input.isConnected) return;
          if (keepFocus || !reuse) {
            input.focus({ preventScroll: true });
            const range = currentInputRange(view, input);
            const selection = view.state.selection.main;
            if (range)
              input.setSelectionRange(
                Math.max(
                  0,
                  Math.min(input.value.length, selection.from - range.from),
                ),
                Math.max(
                  0,
                  Math.min(input.value.length, selection.to - range.from),
                ),
                selection.anchor > selection.head ? "backward" : "forward",
              );
          }
        });
      }
    }
    controller.disposeCopy = installPreviewCodeCopy(dom);
  }

  private selectCell(
    view: EditorView,
    controller: Controller,
    row: number,
    column: number,
    pointer?: { element: HTMLElement; event: MouseEvent },
  ) {
    const { from, to } = controller.widget;
    const target = tableCellRange(view.state, from, to, row, column);
    if (!target || view.state.readOnly) return;
    const position =
      pointer && pointer.event.detail > 0
        ? sourceAtPoint(
            pointer.element,
            view,
            target.from,
            target.to,
            pointer.event,
            { textHitOnly: true, atomicEscapes: true },
          )
        : null;
    view.dispatch({
      effects: editPreviewCell.of({ from, to, row, column }),
      selection: {
        anchor: Math.max(
          target.from,
          Math.min(position ?? target.to, target.to),
        ),
      },
      annotations: isolateHistory.of("before"),
      userEvent: "select.table.cell",
    });
  }

  private leaveTable(
    view: EditorView,
    controller: Controller,
    direction: -1 | 1,
  ) {
    const { from, to, cell } = controller.widget;
    const transaction = createBlockBoundaryNavigation(
      view.state,
      from,
      to,
      direction,
    );
    if (!transaction) return false;
    const neighbour = getBlockBoundaryNeighbour(
      view.state,
      from,
      to,
      direction,
    );
    if (neighbour?.kind === "Table") {
      const model = readTableSource(
        view.state,
        neighbour.from,
        neighbour.to,
      )?.model;
      if (!model) return false;
      const row = direction < 0 ? model.rows.length : 0;
      const column = Math.min(cell?.column ?? 0, model.header.length - 1);
      const target = tableCellRange(
        view.state,
        neighbour.from,
        neighbour.to,
        row,
        column,
      );
      if (!target) return false;
      view.dispatch({
        effects: editPreviewCell.of({
          from: neighbour.from,
          to: neighbour.to,
          row,
          column,
        }),
        selection: EditorSelection.cursor(
          direction < 0 ? target.to : target.from,
        ),
        userEvent: "select.table.cell",
        scrollIntoView: true,
      });
      focusPreviewCell(view);
    } else {
      view.dispatch({ ...transaction, effects: editPreviewCell.of(null) });
      view.focus();
    }
    return true;
  }

  private selectionBounds() {
    return this.cell ? tableSelectionBounds(this.cell) : null;
  }

  private selectRange(
    view: EditorView,
    controller: Controller,
    row: number,
    column: number,
    focus: HTMLElement,
    origin?: { row: number; column: number },
  ) {
    const { from, to, cell } = controller.widget;
    const target = tableCellRange(view.state, from, to, row, column);
    if (!target) return;
    view.dispatch({
      effects: editPreviewCell.of({
        from,
        to,
        row,
        column,
        anchorRow: cell?.anchorRow ?? cell?.row ?? origin?.row ?? row,
        anchorColumn:
          cell?.anchorColumn ?? cell?.column ?? origin?.column ?? column,
        selecting: true,
      }),
      selection: { anchor: target.from },
      userEvent: "select.table.range",
    });
    queueMicrotask(() => {
      if (focus.isConnected) focus.focus({ preventScroll: true });
    });
  }

  private createInput(
    view: EditorView,
    dom: HTMLElement,
    controller: Controller,
  ): HTMLTextAreaElement {
    const input = document.createElement("textarea");
    input.className = "cm-md-cell-input";
    input.rows = 1;
    input.spellcheck = false;
    input.setAttribute(
      "aria-description",
      "Shift+F10 打开表格操作。Ctrl 或 Command+E 选中单元格，Ctrl 或 Command+L 选中当前行，Ctrl 或 Command+Shift+Backspace 删除当前行。Tab 切换单元格，Enter 切换到下一行；Shift+Enter 单元格内换行，Ctrl 或 Command+Enter 插入下一行。上下方向键在首末可见行切换相邻行或退出表格。",
    );
    let plainPaste = false;
    input.addEventListener("paste", (event) => {
      const forcePlain = plainPaste;
      plainPaste = false;
      const { from, to, cell } = controller.widget;
      if (!cell || !event.clipboardData || forcePlain || view.state.readOnly)
        return;
      const data = event.clipboardData;
      const cellRange = currentInputRange(view, input);
      if (
        !controller.composing &&
        !view.composing &&
        cellRange &&
        !cellRange.missing &&
        input.selectionStart !== input.selectionEnd
      ) {
        const start = Math.min(
          cellRange.to,
          cellRange.from + input.selectionStart,
        );
        const end = Math.min(cellRange.to, cellRange.from + input.selectionEnd);
        const selection =
          input.selectionDirection === "backward"
            ? EditorSelection.range(end, start)
            : EditorSelection.range(start, end);
        const link = clipboardLinkPaste(view.state, data, selection);
        if (link) {
          event.preventDefault();
          event.stopPropagation();
          syncPreviewCellSelection(view);
          view.dispatch(link);
          focusPreviewCell(view);
          return;
        }
      }
      const tsv = parseClipboardTable(data.getData("text/plain"), true);
      const markdown =
        htmlClipboardMarkdown(data.getData("text/html"), dom.ownerDocument) ??
        (tsv ? clipboardTableMarkdown(tsv) : null);
      const parsed = markdown ? parseGfmTable(markdown) : null;
      if (!parsed) return;
      const transaction = createTableRangePaste(
        view.state,
        from,
        to,
        cell.row,
        cell.column,
        [parsed.header, ...parsed.rows],
      );
      if (!transaction) return;
      event.preventDefault();
      event.stopPropagation();
      view.dispatch({ ...transaction, annotations: isolateHistory.of("full") });
    });
    const write = (separateHistory = false) => {
      if (controller.disposed || !input.isConnected) return;
      const { from, to, cell } = controller.widget;
      if (!cell || view.state.readOnly) return;
      const normalized = normalizeTableCellInput(input.value);
      const range = currentInputRange(view, input);
      const exactRange =
        range && !range.missing && range.from >= from && range.to <= to
          ? range
          : null;
      if (
        exactRange &&
        view.state.doc.sliceString(exactRange.from, exactRange.to) ===
          normalized
      )
        return;
      let prefix = 0;
      let suffix = 0;
      if (exactRange) {
        const previous = view.state.doc.sliceString(
          exactRange.from,
          exactRange.to,
        );
        while (
          prefix < previous.length &&
          prefix < normalized.length &&
          previous[prefix] === normalized[prefix]
        )
          prefix++;
        while (
          suffix < previous.length - prefix &&
          suffix < normalized.length - prefix &&
          previous[previous.length - 1 - suffix] ===
            normalized[normalized.length - 1 - suffix]
        )
          suffix++;
      }
      const transaction = exactRange
        ? {
            changes: {
              from: exactRange.from + prefix,
              to: exactRange.to - suffix,
              insert: normalized.slice(prefix, normalized.length - suffix),
            },
            selection: EditorSelection.cursor(
              exactRange.from + normalized.length,
            ),
            userEvent: "input.table.cell",
          }
        : createTableCellEdit(
            view.state,
            from,
            to,
            cell.row,
            cell.column,
            input.value,
          );
      if (!transaction) return;
      const start = normalizeTableCellInput(
        input.value.slice(0, input.selectionStart),
      ).length;
      const end = normalizeTableCellInput(
        input.value.slice(0, input.selectionEnd),
      ).length;
      const transactionSelection = transaction.selection;
      const endPosition =
        transactionSelection instanceof EditorSelection
          ? transactionSelection.main.head
          : (transactionSelection?.head ??
            transactionSelection?.anchor ??
            view.state.selection.main.head);
      const contentFrom = endPosition - normalized.length;
      const inputTransaction = view.state.update({
        ...transaction,
        selection: EditorSelection.single(
          contentFrom + start,
          contentFrom + end,
        ),
        userEvent: !exactRange
          ? "input.table.cell"
          : controller.composing
            ? controller.compositionFirst
              ? "input.type.compose.start"
              : "input.type.compose"
            : "input.type.table-cell",
        annotations: [
          typingTableInput.of(true),
          ...(separateHistory ? [isolateHistory.of("full")] : []),
          ...(controller.composing && controller.compositionFirst
            ? [isolateHistory.of("before")]
            : []),
        ],
      });
      controller.writing = true;
      try {
        view.dispatch(inputTransaction);
        if (controller.composing) controller.compositionFirst = false;
      } finally {
        controller.writing = false;
      }
      // Mapping the exact input range retains deliberate edge spaces. Re-parsing
      // the cell would trim them as table padding and move the next insertion.
      const target = exactRange
        ? {
            from: inputTransaction.changes.mapPos(exactRange.from, -1),
            to: inputTransaction.changes.mapPos(exactRange.to, 1),
            missing: false,
            doc: view.state.doc,
          }
        : {
            from: contentFrom,
            to: endPosition,
            missing: false,
            doc: view.state.doc,
          };
      inputRanges.set(input, target);
      if (!controller.composing) {
        input.value = view.state.doc.sliceString(target.from, target.to);
        const selection = view.state.selection.main;
        input.setSelectionRange(
          selection.from - target.from,
          selection.to - target.from,
          selection.anchor > selection.head ? "backward" : "forward",
        );
      }
    };
    const copyCell = (event: ClipboardEvent, cut = false) => {
      if (
        !view.state.facet(copyMarkdownAsPlainText) ||
        !event.clipboardData ||
        controller.composing
      )
        return;
      const start = input.selectionStart;
      const end = input.selectionEnd;
      const range = currentInputRange(view, input);
      if (
        !range ||
        start === end ||
        view.state.doc.sliceString(range.from, range.to) !== input.value
      )
        return;
      const target = {
        from: range.from + start,
        to: range.from + end,
        inlineTable: true,
      };
      const state = view.state.update({
        selection: EditorSelection.single(target.from, target.to),
      }).state;
      const browserWindow = dom.ownerDocument.defaultView!;
      const render = (source: string) =>
        renderMarkdownToSafeHtml(
          source,
          browserWindow,
          state.facet(editingMarkdownProfile),
        );
      const sanitize = (html: string) =>
        sanitizeRenderedMarkdown(html, browserWindow);
      const markdown = prepareClipboardCopy(
        state,
        "markdown",
        render,
        sanitize,
        target,
        true,
      );
      const html = prepareClipboardCopy(
        state,
        "html",
        render,
        sanitize,
        target,
      );
      if (markdown.status !== "ready" || html.status !== "ready") return;
      event.clipboardData.setData("text/plain", markdown.text);
      event.clipboardData.setData(
        "application/x-mdeditor-markdown",
        markdown.text,
      );
      event.clipboardData.setData("text/html", html.text);
      event.preventDefault();
      event.stopPropagation();
      if (cut && !view.state.readOnly) {
        input.setRangeText("", start, end, "end");
        write(true);
      }
    };
    input.addEventListener("copy", (event) => copyCell(event));
    input.addEventListener("cut", (event) => copyCell(event, true));
    input.addEventListener("input", (event) => {
      event.stopPropagation();
      write(
        event instanceof InputEvent && event.inputType === "insertFromPaste",
      );
    });
    input.addEventListener("compositionstart", (event) => {
      event.stopPropagation();
      view.dispatch({ annotations: isolateHistory.of("before") });
      controller.composing = true;
      controller.compositionFirst = true;
    });
    input.addEventListener("compositionend", (event) => {
      event.stopPropagation();
      write();
      controller.composing = false;
      input.value = normalizeTableCellInput(input.value);
      view.dispatch({ effects: typingStyleComposition.of(false) });
      const committed = commitTypingComposition(view.state);
      if (committed) {
        const range = currentInputRange(view, input);
        const commitTransaction = view.state.update(committed);
        controller.writing = true;
        try {
          view.dispatch(commitTransaction);
        } finally {
          controller.writing = false;
        }
        if (range) {
          const target = {
            from: commitTransaction.changes.mapPos(range.from, -1),
            to: commitTransaction.changes.mapPos(range.to, 1),
            missing: false,
            doc: view.state.doc,
          };
          inputRanges.set(input, target);
          input.value = view.state.doc.sliceString(target.from, target.to);
          input.setSelectionRange(
            view.state.selection.main.from - target.from,
            view.state.selection.main.to - target.from,
          );
        }
      }
      view.dispatch({ annotations: isolateHistory.of("after") });
      controller.writing = true;
      try {
        controller.widget.render(dom, view, controller);
      } finally {
        controller.writing = false;
      }
    });
    const syncSelection = () => {
      if (
        controller.disposed ||
        controller.composing ||
        !input.isConnected ||
        !dom.contains(input)
      )
        return;
      const { from, to, cell } = controller.widget;
      const liveCell = view.state.field(previewCellState, false);
      if (
        !cell ||
        !liveCell ||
        liveCell.idle ||
        liveCell.selecting ||
        String(liveCell.row) !== input.dataset.row ||
        String(liveCell.column) !== input.dataset.column
      )
        return;
      const target =
        currentInputRange(view, input) ??
        tableCellRange(view.state, from, to, liveCell.row, liveCell.column);
      if (
        !target ||
        target.from < 0 ||
        target.to < target.from ||
        target.to > view.state.doc.length
      )
        return;
      const start = Math.min(target.to, target.from + input.selectionStart);
      const end = Math.min(target.to, target.from + input.selectionEnd);
      const backward = input.selectionDirection === "backward";
      const anchor = backward ? end : start;
      const head = backward ? start : end;
      if (
        view.state.selection.main.anchor !== anchor ||
        view.state.selection.main.head !== head
      ) {
        view.dispatch({
          selection: EditorSelection.single(anchor, head),
          userEvent: "select.table.cell",
        });
      }
    };
    input.addEventListener("select", syncSelection);
    input.addEventListener("keyup", syncSelection);
    input.addEventListener("click", syncSelection);
    input.addEventListener("keydown", (event) => {
      event.stopPropagation();
      plainPaste = isPlainPasteShortcut(event);
      if (
        controller.disposed ||
        !input.isConnected ||
        event.isComposing ||
        controller.composing ||
        event.keyCode === 229
      )
        return;
      const { from, to, cell } = controller.widget;
      if (!cell) return;
      if (matchTableKeyboardShortcut(event)) {
        syncSelection();
        if (runTableKeyboardShortcut(view, event, true)) return;
      }
      if (
        event.key === "Enter" &&
        (event.ctrlKey || event.metaKey) &&
        event.altKey &&
        !event.shiftKey
      ) {
        syncSelection();
        if (
          navigateMarkdownFootnote(view, view.state.selection.main.head, true)
        )
          event.preventDefault();
        return;
      }
      if (
        event.key === "Enter" &&
        (event.ctrlKey || event.metaKey) &&
        !event.shiftKey &&
        !event.altKey
      ) {
        event.preventDefault();
        syncSelection();
        const transaction = createTableEditTransaction(
          view.state,
          "addRowAfter",
        );
        if (!transaction) return;
        view.dispatch({
          ...transaction,
          annotations: isolateHistory.of("full"),
        });
        this.selectCell(view, controller, cell.row + 1, cell.column);
        focusPreviewCell(view);
        return;
      }
      if (
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        event.key === "Enter" &&
        event.shiftKey
      ) {
        event.preventDefault();
        if (view.state.readOnly) return;
        input.setRangeText(
          "\n",
          input.selectionStart,
          input.selectionEnd,
          "end",
        );
        write();
        return;
      }
      if (
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !event.shiftKey &&
        ["ArrowUp", "ArrowDown"].includes(event.key)
      ) {
        const direction = event.key === "ArrowUp" ? -1 : 1;
        if (!isCellCaretAtVerticalEdge(input, direction)) return;
        const model = readTableSource(view.state, from, to)?.model;
        if (!model) return;
        const row = cell.row + direction;
        if (row < 0 || row > model.rows.length) {
          if (this.leaveTable(view, controller, direction))
            event.preventDefault();
        } else {
          event.preventDefault();
          const offset = input.selectionStart;
          this.selectCell(view, controller, row, cell.column);
          const target = tableCellRange(view.state, from, to, row, cell.column);
          if (target)
            view.dispatch({
              selection: EditorSelection.cursor(
                Math.min(target.to, target.from + offset),
              ),
              userEvent: "select.table.cell",
            });
          focusPreviewCell(view);
        }
        return;
      }
      if (
        (event.ctrlKey || event.metaKey) &&
        !event.shiftKey &&
        !event.altKey &&
        ["b", "i", "k", "\\"].includes(event.key.toLowerCase())
      ) {
        event.preventDefault();
        syncSelection();
        const command: MarkdownFormatCommand =
          event.key.toLowerCase() === "b"
            ? "bold"
            : event.key.toLowerCase() === "i"
              ? "italic"
              : event.key === "\\"
                ? "clearStyles"
                : "link";
        view.dispatch({
          ...createMarkdownFormattingTransaction(view.state, command),
          scrollIntoView: false,
        });
        focusPreviewCell(view);
        return;
      }
      if (runTableHistoryShortcut(view, event)) return;
      if (event.key === "Escape") {
        event.preventDefault();
        if (to === view.state.doc.length && from === 0) {
          view.dispatch({
            effects: editPreviewCell.of({
              ...cell,
              idle: true,
              selecting: false,
            }),
          });
          dom.focus({ preventScroll: true });
          return;
        }
        view.dispatch({
          effects: editPreviewCell.of(null),
          selection: {
            anchor: Math.min(
              view.state.doc.length,
              to < view.state.doc.length ? to + 1 : Math.max(0, from - 1),
            ),
          },
        });
        view.focus();
        return;
      }
      if (event.key !== "Tab" && event.key !== "Enter") return;
      event.preventDefault();
      const model = readTableSource(view.state, from, to)?.model;
      if (!model) return;
      const columns = model.header.length;
      const direction = event.shiftKey ? -1 : 1;
      const index =
        cell.row * columns +
        cell.column +
        (event.key === "Enter" ? columns * direction : direction);
      if (index < 0) return;
      const row = Math.floor(index / columns);
      const column = index % columns;
      if (row > model.rows.length) {
        const transaction = createTableEditTransaction(
          view.state,
          "addRowAfter",
        );
        if (!transaction) return;
        view.dispatch({
          ...transaction,
          scrollIntoView: false,
          annotations: isolateHistory.of("full"),
        });
      }
      this.selectCell(view, controller, row, column);
    });
    return input;
  }

  override destroy(dom: HTMLElement): void {
    const controller = controllers.get(dom);
    if (controller) {
      controller.disposed = true;
      endTableDrag(controller);
      controller.disposeCopy();
    }
    controllers.delete(dom);
  }

  override ignoreEvent(): boolean {
    return true;
  }
}
