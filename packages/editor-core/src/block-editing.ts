import {
  deleteCharBackward,
  deleteCharForward,
  isolateHistory,
  insertNewlineAndIndent,
} from "@codemirror/commands";
import { deleteMarkupBackward } from "@codemirror/lang-markdown";
import { ensureSyntaxTree } from "@codemirror/language";
import {
  EditorSelection,
  Prec,
  Text,
  countColumn,
  type ChangeSet,
  type EditorState,
  type Transaction,
  type TransactionSpec,
} from "@codemirror/state";
import { keymap } from "@codemirror/view";
import { collectMarkdownExtensionRanges } from "@mdeditor/markdown";
import { readContainerSource } from "./container-source.js";
import { collectContainerLines } from "./container-presentation.js";
import {
  editingMarkdownProfile,
  protectedMathRanges,
} from "./editing-context.js";
import {
  formatSelectedTextStyleWithRanges,
  inlineStyleBoundary,
} from "./inline-formatting.js";
import { markdownLinkAtPosition } from "./link-editing.js";
import { dispatchSelectionDeletion } from "./selection-deletion-history.js";
import {
  selectionUsesBoundary,
  type SelectionCaret,
} from "./selection-caret.js";
import {
  containerBreakText,
  lineContentStart,
  orderedContainerSiblings,
} from "./container-prefix.js";
import {
  createLiteralSelectionEdit,
  createStructuralSelectionEditTransaction,
  isLiteralBlockRange,
} from "./structural-selection.js";
import {
  createTableSelectionEdit,
  type MappedSelectionEdit,
} from "./table-selection.js";

const proseNode = (name: string) =>
  name === "Paragraph" ||
  name === "Task" ||
  /^(?:ATXHeading[1-6]|SetextHeading[12])$/u.test(name);
type SyntaxNode = NonNullable<ReturnType<typeof ensureSyntaxTree>>["topNode"];

const plainDocuments = new WeakMap<Text, boolean>();

/** A stable plain prefix lets deletion retain both ends without splitting them. */
function plainParagraphDeletion(state: EditorState, paragraph: SyntaxNode) {
  if (
    state.doc.lines !== 1 ||
    paragraph.name !== "Paragraph" ||
    paragraph.from !== 0 ||
    paragraph.to !== state.doc.length ||
    paragraph.firstChild ||
    paragraph.parent?.name !== "Document" ||
    paragraph.prevSibling ||
    paragraph.nextSibling ||
    state.selection.ranges.some((range) => range.from < 16)
  )
    return false;
  let plain = plainDocuments.get(state.doc);
  if (plain === undefined) {
    // No ASCII delimiters, newlines, tabs or escapes can meet at the cut.
    plain = !/[^A-Za-z0-9 \u{80}-\u{10ffff}]/u.test(state.doc.toString());
    plainDocuments.set(state.doc, plain);
  }
  return plain;
}

export function nextMarkdownContainerPrefix(prefix: string): string | null {
  if (
    !prefix.trim() ||
    !/^(?:[ \t]*>[ \t]?)*[ \t]*(?:(?:[-+*]|\d+[.)])[ \t]+(?:\[[ xX]\][ \t]+)?)?$/u.test(
      prefix,
    )
  )
    return null;
  return prefix
    .replace(/\d+(?=[.)][ \t])/u, (number) => String(Number(number) + 1))
    .replace(/\[[xX]\]/u, "[ ]");
}

function lineContinuationPrefix(
  prefix: string,
  tabSize: number,
): string | null {
  if (prefix.trim() && !nextMarkdownContainerPrefix(prefix)) return null;
  const item = /(?:[-+*]|\d+[.)])[ \t]+(?:\[[ xX]\][ \t]+)?$/u.exec(prefix);
  if (!item) return prefix;
  const before = prefix.slice(0, item.index);
  const marker = item[0].replace(/\[[ xX]\][ \t]+$/u, "");
  return (
    before +
    " ".repeat(
      countColumn(before + marker, tabSize) - countColumn(before, tabSize),
    )
  );
}

/** Keep both retained ends balanced when a source selection crosses blocks. */
export function createSelectionEditTransaction(
  state: EditorState,
  kind: "paragraph" | "line" | "delete",
  boundaryCaret: SelectionCaret = false,
): TransactionSpec | null {
  return (
    createSelectionEditWithPositions(state, kind, boundaryCaret)?.transaction ??
    null
  );
}

export function createSelectionEditWithPositions(
  state: EditorState,
  kind: "paragraph" | "line" | "delete",
  boundaryCaret: SelectionCaret = false,
  parked: readonly number[] = [],
): MappedSelectionEdit | null {
  const literal = createLiteralSelectionEdit(
    state,
    kind,
    boundaryCaret,
    (current, edit, boundary, points) =>
      createSelectionEditWithPositions(current, edit, boundary, points) ??
      balancedSelectionEdit(current, edit, boundary, points),
    parked,
  );
  if (literal) return literal;
  if (kind === "line") {
    const container = createContainerLineEdit(state, parked);
    if (container) return container;
  }
  const table = createTableSelectionEdit(
    state,
    kind,
    boundaryCaret,
    balancedSelectionEdit,
    (cell, only) => createParagraphBreakTransaction(cell, true, { only }),
    parked,
  );
  if (table) return table;
  if (!parked.length) {
    const structural = createStructuralSelectionEditTransaction(
      state,
      kind,
      boundaryCaret,
      (expanded) => selectionEditTransaction(expanded, "delete"),
      (current, edit) =>
        createSelectionEditWithPositions(current, edit)?.transaction ??
        createParagraphBreakTransaction(current, false, {
          lineBreak: edit === "line",
          continueContainers: true,
        }),
      contentEdges,
    );
    if (structural) return { transaction: structural, parked: [] };
  }
  return selectionEditTransaction(state, kind, boundaryCaret, parked);
}

function createContainerLineEdit(
  state: EditorState,
  parked: readonly number[] = [],
): MappedSelectionEdit | null {
  const original = state.selection.ranges;
  const combined = EditorSelection.create([
    ...original,
    ...parked.map((at) => EditorSelection.cursor(at)),
  ]);
  const active = original.map((range) =>
    combined.ranges.findIndex(
      (value) => value.anchor === range.anchor && value.head === range.head,
    ),
  );
  const inactive = parked.map((at) =>
    combined.ranges.findIndex((range) => range.empty && range.head === at),
  );
  if (active.some((id) => id < 0) || inactive.some((id) => id < 0)) return null;
  const current = state.update({ selection: combined, filter: false }).state;
  const built = createParagraphBreakWithPositions(current, true, {
    only: new Set(active),
    continueContainers: true,
    lineBreak: true,
    containersOnly: true,
  });
  if (!built?.positions) return null;
  const positions = built.positions;
  const selection = EditorSelection.create(
    active.map((id) => EditorSelection.cursor(positions[id]!)),
    state.selection.mainIndex,
  );
  if (selection.ranges.length !== original.length) return null;
  return {
    transaction: {
      ...built.transaction,
      selection,
      userEvent: "input.newline",
    },
    parked: inactive.map((id) => positions[id]!),
  };
}

function balancedSelectionEdit(
  state: EditorState,
  kind: "paragraph" | "line" | "delete",
  boundaryCaret: SelectionCaret,
  parked: readonly number[],
): MappedSelectionEdit | null {
  const balanced = selectionEditTransaction(state, kind, boundaryCaret, parked);
  if (balanced || kind === "delete") return balanced;
  // A same-paragraph split uses the formatter's inactive lanes to retain carets.
  const selected = state.selection.ranges;
  const combined = EditorSelection.create([
    ...selected,
    ...parked.map((at) => EditorSelection.cursor(at)),
  ]);
  const selectedIds = selected.map((range) =>
    combined.ranges.findIndex(
      (value) => value.anchor === range.anchor && value.head === range.head,
    ),
  );
  const parkedIds = parked.map((at) =>
    combined.ranges.findIndex((value) => value.empty && value.head === at),
  );
  if (selectedIds.some((id) => id < 0) || parkedIds.some((id) => id < 0))
    return null;
  const combinedState = state.update({
    selection: combined,
    filter: false,
  }).state;
  const paragraph = createParagraphBreakWithPositions(combinedState, true, {
    only: new Set(selectedIds),
  });
  if (!paragraph?.positions) return null;
  if (kind === "line") {
    let transaction: Transaction | undefined;
    insertNewlineAndIndent({
      state,
      dispatch: (value) => {
        transaction = value;
      },
    });
    if (!transaction) return null;
    return {
      transaction: {
        changes: transaction.changes,
        selection: transaction.newSelection,
        effects: transaction.effects,
        userEvent: "input.newline",
      },
      parked: parked.map((at) => transaction!.changes.mapPos(at)),
    };
  }
  const positions = paragraph.positions;
  const selection = EditorSelection.create(
    selectedIds.map((id) => EditorSelection.cursor(positions[id]!)),
    state.selection.mainIndex,
  );
  if (selection.ranges.length !== selected.length) return null;
  return {
    transaction: {
      ...paragraph.transaction,
      selection,
    },
    parked: parkedIds.map((id) => positions[id]!),
  };
}

function selectionEditTransaction(
  state: EditorState,
  kind: "paragraph" | "line" | "delete",
  boundaryCaret: SelectionCaret = false,
  parked: readonly number[] = [],
  joining?: readonly {
    first: SyntaxNode;
    last: SyntaxNode;
    blank?: boolean;
    caret?: number;
  }[],
): {
  readonly transaction: TransactionSpec;
  readonly parked: readonly number[];
  readonly boundaries: readonly number[];
} | null {
  if (state.readOnly || state.selection.ranges.some((range) => range.empty))
    return null;
  const tree = ensureSyntaxTree(state, state.selection.ranges.at(-1)!.to, 50);
  if (!tree) return null;
  const endpoint = (at: number, bias: -1 | 1) => {
    let node = tree.resolve(at, bias);
    while (
      node.parent &&
      !proseNode(node.name) &&
      !["FencedCode", "CodeBlock", "Table"].includes(node.name) &&
      node.parent.name !== "Document"
    )
      node = node.parent;
    return node;
  };
  const plainDeletion =
    kind === "delete" &&
    !joining &&
    !!tree.topNode.firstChild &&
    plainParagraphDeletion(state, tree.topNode.firstChild);
  const plans = state.selection.ranges.map((range, id) => {
    const first = joining?.[id]?.first ?? endpoint(range.from, 1);
    const last = joining?.[id]?.last ?? endpoint(range.to, -1);
    const start =
      !plainDeletion &&
      !joining?.[id]?.blank &&
      !(joining && first.name === "Document") &&
      range.from > first.from &&
      range.from < first.to;
    const end =
      !plainDeletion &&
      !joining?.[id]?.blank &&
      !(joining && last.name === "Document") &&
      range.to > last.from &&
      range.to < last.to;
    return {
      range,
      first,
      last,
      start,
      end,
      blank: joining?.[id]?.blank,
      caret: joining?.[id]?.caret,
    };
  });
  if (
    kind !== "delete" &&
    plans.every(
      (plan) =>
        proseNode(plan.first.name) &&
        plan.first.from === plan.last.from &&
        plan.first.to === plan.last.to &&
        !protectedMathRanges(state, plan.range.from, plan.range.to, tree)
          .length,
    )
  )
    return null;
  if (
    plans.some(
      (plan) =>
        (plan.start && !proseNode(plan.first.name)) ||
        (plan.end && !proseNode(plan.last.name)),
    )
  )
    return null;
  const positions = plans.flatMap((plan) => [
    ...(plan.start ? [plan.range.from] : []),
    ...(plan.end ? [plan.range.to] : []),
  ]);
  let changes: ChangeSet = state.changes([]);
  let split = state;
  const cuts = new Map<number, number>();
  let parkedPositions = parked;
  if (positions.length) {
    const locations = [...new Set([...positions, ...parked])].sort(
      (a, b) => a - b,
    );
    const endpoints = state.update({
      selection: EditorSelection.create(
        locations.map((at) => EditorSelection.cursor(at)),
      ),
      filter: false,
    }).state;
    if (endpoints.selection.ranges.length !== locations.length) return null;
    const built = createParagraphBreakWithPositions(endpoints, true, {
      only: new Set(positions.map((at) => locations.indexOf(at))),
    });
    if (!built?.transaction.changes || !built.positions) return null;
    const splitPositions = built.positions;
    const result = endpoints.update({ ...built.transaction, filter: false });
    split = result.state;
    changes = result.changes;
    positions.forEach((at) =>
      cuts.set(at, splitPositions[locations.indexOf(at)]!),
    );
    parkedPositions = parked.map(
      (at) => splitPositions[locations.indexOf(at)]!,
    );
  }
  const edits: { from: number; to: number; insert: Text }[] = [];
  const previousJoin = (plan: (typeof plans)[number]) =>
    plans.find(
      (other) =>
        !other.blank &&
        other !== plan &&
        other.first.from !== other.last.from &&
        other.last.from === plan.first.from &&
        other.last.to === plan.first.to &&
        other.range.to <= plan.range.from,
    );
  const destination = (plan: (typeof plans)[number]) => {
    let current = plan;
    for (let count = 0; count < plans.length; count++) {
      const previous = previousJoin(current);
      if (!previous) break;
      current = previous;
    }
    return current.first;
  };
  const transportPrefix = (from: number, to: number, prefix: string) => {
    if (plans.some((plan) => plan.range.from <= from && to <= plan.range.to))
      return;
    const edit = {
      from: changes.mapPos(from, -1),
      to: changes.mapPos(to, 1),
      insert: Text.of([prefix]),
    };
    if (
      !edits.some(
        (other) =>
          other.from === edit.from &&
          other.to === edit.to &&
          other.insert.eq(edit.insert),
      )
    )
      edits.push(edit);
  };
  const caretPositions: { at: number; offset: number }[] = [];
  const parkedConversions = new Map<number, { at: number; offset: number }>();
  for (const plan of plans) {
    const from = plan.start
      ? cuts.get(plan.range.from)! - 2
      : changes.mapPos(plan.range.from, -1);
    let to = plan.end
      ? cuts.get(plan.range.to)!
      : changes.mapPos(plan.range.to, 1);
    if (plan.blank) {
      edits.push({ from, to, insert: Text.empty });
      caretPositions.push({ at: changes.mapPos(plan.caret!, -1), offset: 0 });
      continue;
    }
    if (joining && /^ATXHeading[1-6]$/u.test(plan.last.name)) {
      const mark = plan.last.getChild("HeaderMark")!;
      to = Math.max(to, changes.mapPos(mark.to, 1));
      while (
        to < split.doc.length &&
        /[ \t]/u.test(split.doc.sliceString(to, to + 1))
      )
        to++;
      const marks = plan.last.getChildren("HeaderMark");
      if (marks.length > 1) {
        const closing = marks.at(-1)!;
        let tail = changes.mapPos(closing.from, -1);
        while (
          tail > to &&
          /[ \t]/u.test(split.doc.sliceString(tail - 1, tail))
        )
          tail--;
        edits.push({
          from: tail,
          to: changes.mapPos(plan.last.to, 1),
          insert: Text.empty,
        });
      }
    }
    if (joining && /^SetextHeading[12]$/u.test(plan.last.name)) {
      const underline = state.doc.lineAt(plan.last.to);
      edits.push({
        from: changes.mapPos(underline.from - 1, -1),
        to: changes.mapPos(plan.last.to, 1),
        insert: Text.empty,
      });
    }
    if (
      joining &&
      plan.first.from !== plan.last.from &&
      proseNode(plan.last.name)
    ) {
      const continuation =
        containerBreakText(state, destination(plan), "line")?.slice(1) ?? "";
      const bodyTo = /^SetextHeading[12]$/u.test(plan.last.name)
        ? state.doc.lineAt(plan.last.to).from - 1
        : plan.last.to;
      const projection = readContainerSource(
        state,
        tree,
        plan.last.from,
        bodyTo,
      );
      for (const row of projection.rows.slice(1)) {
        const line = state.doc.lineAt(row.from);
        if (state.doc.sliceString(line.from, row.from) === continuation)
          continue;
        transportPrefix(line.from, row.from, continuation);
      }
      let item: SyntaxNode | null = plan.last.parent;
      while (item && !["ListItem", "Document"].includes(item.name))
        item = item.parent;
      let sharedItem = false;
      for (
        let parent = destination(plan).parent;
        parent;
        parent = parent.parent
      )
        if (
          item &&
          parent.name === "ListItem" &&
          parent.from === item.from &&
          parent.to === item.to
        )
          sharedItem = true;
      if (item?.name === "ListItem" && !sharedItem && item.to > plan.last.to) {
        const oldPrefix =
          containerBreakText(state, plan.last, "line")?.slice(1) ?? "";
        if (oldPrefix !== continuation) {
          const tailFrom = Math.min(
            state.doc.length,
            state.doc.lineAt(plan.last.to).to + 1,
          );
          const prefixes = collectContainerLines(
            state,
            tree,
            tailFrom,
            item.to,
            item,
          );
          for (const prefix of prefixes) {
            const blank = prefix.prefixTo === state.doc.lineAt(prefix.from).to;
            const nextPrefix = blank ? continuation.trimEnd() : continuation;
            if (
              state.doc.sliceString(prefix.from, prefix.prefixTo) === nextPrefix
            )
              continue;
            transportPrefix(prefix.from, prefix.prefixTo, nextPrefix);
          }
        }
      }
    }
    if (from > to) return null;
    let separator =
      kind === "paragraph"
        ? "\n\n"
        : kind === "line"
          ? "\n"
          : inlineStyleBoundary;
    const firstLine = state.doc.lineAt(plan.first.from);
    const taskMarker =
      plan.first.name === "Task" ? plan.first.getChild("TaskMarker") : null;
    const prefix =
      state.doc.sliceString(firstLine.from, plan.first.from) +
      (taskMarker
        ? state.doc.sliceString(taskMarker.from, taskMarker.to) + " "
        : "");
    const nextPrefix = nextMarkdownContainerPrefix(prefix);
    const containerBreak =
      kind === "delete" ? null : containerBreakText(state, plan.first, kind);
    if (containerBreak) separator = containerBreak;
    else if (kind === "paragraph" && nextPrefix) separator = "\n" + nextPrefix;
    if (kind === "line" && !containerBreak) {
      const continuation = lineContinuationPrefix(prefix, state.tabSize);
      if (continuation === null) return null;
      separator += continuation;
    }
    const leftFrom = changes.mapPos(plan.first.from, -1);
    let caret = from;
    let caretOffset = 0;
    if (kind === "delete" && plan.start) {
      const left = split.doc.sliceString(leftFrom, from);
      const keepWhitespace = /[ \t]/u.test(
        state.doc.sliceString(
          Math.max(0, plan.range.from - 1),
          plan.range.from,
        ),
      );
      if (
        /^SetextHeading[12]$/u.test(plan.first.name) &&
        !previousJoin(plan) &&
        left.trim()
      ) {
        const underline = split.doc.lineAt(from);
        const titleTo = underline.from - 1;
        const marker = "#".repeat(Number(plan.first.name.slice(-1))) + " ";
        const titleTree = ensureSyntaxTree(split, titleTo, 50);
        if (!titleTree) return null;
        const title = readContainerSource(split, titleTree, leftFrom, titleTo);
        const titleOffset = (position: number) => {
          for (const row of title.rows)
            if (position <= row.to)
              return row.offset + Math.max(0, position - row.from);
          return title.source.length;
        };
        edits.push({
          from: leftFrom,
          to: from,
          insert: Text.of([marker + title.source.replaceAll("\n", " ")]),
        });
        parkedPositions.forEach((position, index) => {
          if (position >= leftFrom && position <= titleTo)
            parkedConversions.set(index, {
              at: leftFrom,
              offset: marker.length + titleOffset(position),
            });
        });
        caret = leftFrom;
        caretOffset =
          marker.length +
          titleOffset(
            contentEdges(split, leftFrom, titleTo, keepWhitespace).end,
          );
      } else {
        const leftEnd =
          previousJoin(plan) && /^SetextHeading[12]$/u.test(plan.first.name)
            ? changes.mapPos(state.doc.lineAt(plan.first.to).from - 1, 1)
            : from;
        caret = contentEdges(split, leftFrom, leftEnd, keepWhitespace).end;
        if (
          taskMarker &&
          left.trim() === state.doc.sliceString(taskMarker.from, taskMarker.to)
        )
          caret = from;
        if (
          joining &&
          !previousJoin(plan) &&
          /^ATXHeading[1-6]$/u.test(plan.first.name)
        ) {
          const marks = plan.first.getChildren("HeaderMark");
          const closing = marks.at(-1);
          if (closing && marks.length > 1) {
            let tail = changes.mapPos(closing.from, -1);
            while (
              tail > caret &&
              /[ \t]/u.test(split.doc.sliceString(tail - 1, tail))
            )
              tail--;
            edits.push({ from: tail, to: from, insert: Text.empty });
          }
        }
      }
    }
    if (kind === "delete") {
      const left = split.doc.sliceString(leftFrom, from);
      const right = split.doc.sliceString(to, changes.mapPos(plan.last.to, 1));
      if (
        (joining &&
          (plan.first.name === "Document" || plan.last.name === "Document")) ||
        !left.trim() ||
        !right.trim() ||
        (!/[*_~`\\]$/u.test(left) && !/^[*_~`]/u.test(right))
      )
        separator = "";
    }
    edits.push({ from, to, insert: Text.of(separator.split("\n")) });
    caretPositions.push(
      kind !== "delete"
        ? { at: from, offset: separator.length }
        : selectionUsesBoundary(state, plan.range.from, boundaryCaret)
          ? { at: from, offset: 0 }
          : { at: caret, offset: caretOffset },
    );
  }
  edits.sort((a, b) => a.from - b.from);
  for (let id = 1; id < edits.length; id++) {
    const previous = edits[id - 1]!,
      current = edits[id]!;
    if (current.from >= previous.to) continue;
    // A shared middle heading's discarded tail may touch the next join gap.
    if (!joining || (previous.insert.length && current.insert.length))
      return null;
    edits.splice(id - 1, 2, {
      from: previous.from,
      to: Math.max(previous.to, current.to),
      insert: previous.insert.length ? previous.insert : current.insert,
    });
    id--;
  }
  const removal = split.changes(edits);
  return {
    transaction: {
      changes: changes.compose(removal),
      selection: EditorSelection.create(
        caretPositions.map(({ at, offset }) =>
          EditorSelection.cursor(removal.mapPos(at, -1) + offset),
        ),
        state.selection.mainIndex,
      ),
      scrollIntoView: true,
      annotations: isolateHistory.of("full"),
      userEvent:
        kind === "paragraph"
          ? "input.new-paragraph"
          : kind === "line"
            ? "input.newline"
            : "delete.selection",
    },
    parked: parkedPositions.map((at, index) => {
      const converted = parkedConversions.get(index);
      return converted
        ? removal.mapPos(converted.at, -1) + converted.offset
        : removal.mapPos(at);
    }),
    boundaries: plans.map((plan) =>
      removal.mapPos(
        plan.start
          ? cuts.get(plan.range.from)! - 2
          : changes.mapPos(plan.range.from, -1),
        -1,
      ),
    ),
  };
}

/** Join at visible prose boundaries rather than deleting hidden source marks. */
export function createCaretDeleteTransaction(
  state: EditorState,
  direction: -1 | 1,
): TransactionSpec | null {
  if (state.readOnly) return null;
  // Ordinary character deletion must not walk or finish parsing the document.
  const carets = state.selection.ranges.filter((range) => range.empty);
  if (!carets.length) return null;
  const localTree = ensureSyntaxTree(
    state,
    Math.max(
      ...carets.map((range) => state.doc.lineAt(range.head).to),
      state.selection.ranges.at(-1)!.to,
    ),
    50,
  );
  if (!localTree) return null;
  const tableSelected = state.selection.ranges.some((range) => {
    if (range.empty) return false;
    if (isLiteralBlockRange(state, range)) return true;
    const tableAt = (at: number, bias: -1 | 1) => {
      let node = localTree.resolve(at, bias);
      while (node.parent && node.name !== "Table") node = node.parent;
      return node.name === "Table" ? node : null;
    };
    const first = tableAt(range.from, 1);
    return first && tableAt(range.to, -1)?.from === first.from;
  });
  const possible = carets.some((range) => {
    const line = state.doc.lineAt(range.head);
    if (/^[ \t>]*$/u.test(line.text)) return true;
    let node = localTree.resolve(range.head, direction < 0 ? 1 : -1);
    while (node.parent && !proseNode(node.name)) node = node.parent;
    if (!proseNode(node.name)) return false;
    const task = node.name === "Task" ? node.getChild("TaskMarker") : null;
    const local = contentEdges(
      state,
      Math.max(task?.to ?? node.from, line.from),
      Math.min(node.to, line.to),
    );
    return direction < 0
      ? range.head >= line.from && range.head <= local.start
      : range.head >= local.end && range.head <= line.to;
  });
  if (!possible && !tableSelected) return null;
  const tree = ensureSyntaxTree(state, state.doc.length, 50);
  if (!tree) return null;
  const nodes: SyntaxNode[] = [];
  let visited = 0;
  const exhausted = new Error("Join traversal budget exceeded");
  try {
    tree.iterate({
      enter(ref) {
        if (++visited > 50000) throw exhausted;
        if (proseNode(ref.name)) {
          if (
            !protectedMathRanges(state, ref.from, ref.to, tree).some(
              (span) =>
                span.to === ref.to &&
                (span.from === ref.from ||
                  (ref.name === "Task" &&
                    /^\[[ xX]\][ \t]*$/u.test(
                      state.doc.sliceString(ref.from, span.from),
                    ))),
            )
          )
            nodes.push(ref.node);
          return false;
        }
      },
    });
  } catch (error) {
    if (error === exhausted) return null;
    throw error;
  }
  const edges = (node: SyntaxNode) => {
    const end = /^SetextHeading[12]$/u.test(node.name)
      ? state.doc.lineAt(node.to).from - 1
      : node.to;
    const task = node.name === "Task" ? node.getChild("TaskMarker") : null;
    return contentEdges(state, task?.to ?? node.from, end);
  };
  const boundary = (
    head: number,
  ):
    | { anchor: number }
    | {
        from: number;
        to: number;
        first: SyntaxNode;
        last: SyntaxNode;
        blank?: boolean;
        caret?: number;
      }
    | null => {
    const line = state.doc.lineAt(head);
    const index = nodes.findIndex(
      (node) => node.from <= head && node.to >= head,
    );
    const current = nodes[index];
    if (current) {
      const whole = edges(current);
      const edge = direction < 0 ? whole.start : whole.end;
      const raw =
        direction < 0 ? Math.max(line.from, current.from) : current.to;
      const atWhole =
        direction < 0
          ? head >= raw && head <= edge
          : head >= edge && head <= raw;
      if (!atWhole && current.name === "Paragraph") {
        const local = contentEdges(
          state,
          Math.max(current.from, line.from),
          Math.min(current.to, line.to),
        );
        const atLine =
          direction < 0
            ? head >= line.from && head <= local.start
            : head >= local.end && head <= line.to;
        if (atLine) {
          const neighbourAt = direction < 0 ? line.from - 1 : line.to + 1;
          if (neighbourAt >= current.from && neighbourAt <= current.to) {
            const neighbour = state.doc.lineAt(neighbourAt);
            const other = contentEdges(
              state,
              Math.max(current.from, neighbour.from),
              Math.min(current.to, neighbour.to),
            );
            return {
              from: direction < 0 ? other.end : local.end,
              to: direction < 0 ? local.start : other.start,
              first: current,
              last: current,
            };
          }
        }
      }
      if (!atWhole) return null;
      const neighbour = nodes[index + direction];
      if (neighbour) {
        const first = direction < 0 ? neighbour : current;
        const last = direction < 0 ? current : neighbour;
        const firstLine = state.doc.lineAt(first.to),
          lastLine = state.doc.lineAt(last.from);
        let intermediateItem = false;
        tree.iterate({
          from: first.to,
          to: last.from,
          enter(ref) {
            if (
              ["ListMark", "TaskMarker"].includes(ref.name) &&
              state.doc.lineAt(ref.from).number < lastLine.number
            )
              intermediateItem = true;
          },
        });
        const gap =
          !intermediateItem && lastLine.number - firstLine.number <= 2
            ? readContainerSource(state, tree, first.to, last.from).source
            : null;
        // A raw block or an extra blank paragraph must not be swallowed.
        if (gap !== null && /^[ \t]*\n(?:[ \t]*\n)?[ \t]*$/u.test(gap))
          return { from: edges(first).end, to: edges(last).start, first, last };
      }
      const block = getBlockBoundaryNeighbour(
        state,
        current.from,
        current.to,
        direction,
      );
      if (
        block &&
        !nodes.some((node) => node.from >= block.from && node.to <= block.to)
      )
        return { anchor: block.anchor };
      const blankAt =
        direction < 0
          ? state.doc.lineAt(current.from).from - 1
          : current.to + 1;
      if (blankAt >= 0 && blankAt <= state.doc.length) {
        const blank = state.doc.lineAt(blankAt);
        if (/^[ \t>]*$/u.test(blank.text)) {
          const nextNumber = blank.number + direction;
          const second =
            nextNumber > 0 && nextNumber <= state.doc.lines
              ? state.doc.line(nextNumber)
              : null;
          const rows =
            second && /^[ \t>]*$/u.test(second.text)
              ? [blank, second]
              : [blank];
          return {
            from: Math.min(...rows.map((row) => row.from)),
            to: Math.min(
              state.doc.length,
              Math.max(...rows.map((row) => row.to + 1)),
            ),
            first: current,
            last: current,
            blank: true,
            caret: head,
          };
        }
      }
      return null;
    }
    if (!/^[ \t>]*$/u.test(line.text)) return null;
    const neighbour =
      direction < 0
        ? [...nodes].reverse().find((node) => node.to < head)
        : nodes.find((node) => node.from > head);
    if (!neighbour) return null;
    const gap =
      direction < 0
        ? readContainerSource(state, tree, neighbour.to, head).source
        : readContainerSource(state, tree, head, neighbour.from).source;
    if (!/^[ \t]*\n(?:[ \t]*\n)?[ \t]*$/u.test(gap)) return null;
    return direction < 0
      ? {
          from: edges(neighbour).end,
          to: head,
          first: neighbour,
          last: tree.topNode,
        }
      : {
          from: head,
          to: edges(neighbour).start,
          first: tree.topNode,
          last: neighbour,
        };
  };
  const balanced: number[] = [];
  const ordinary: number[] = [];
  const plans: {
    from: number;
    to: number;
    first: SyntaxNode;
    last: SyntaxNode;
    blank?: boolean;
    caret?: number;
  }[] = [];
  const navigation = new Map<number, number>();
  const aliases = new Map<number, number>();
  for (const [id, range] of state.selection.ranges.entries()) {
    const join = range.empty ? boundary(range.head) : null;
    if (join && "anchor" in join) navigation.set(id, join.anchor);
    else if (join && join.from < join.to) {
      const duplicate = plans.findIndex(
        (plan) => plan.from === join.from && plan.to === join.to,
      );
      if (duplicate >= 0) aliases.set(id, balanced[duplicate]!);
      else {
        balanced.push(id);
        plans.push(join);
      }
    } else ordinary.push(id);
  }
  if (!balanced.length && !navigation.size && !tableSelected) return null;
  for (let id = 1; id < plans.length; id++)
    if (plans[id]!.from <= plans[id - 1]!.to) return null;
  const selection = balanced.length
    ? state.update({
        selection: EditorSelection.create(
          plans.map((plan) => EditorSelection.range(plan.from, plan.to)),
          Math.max(
            0,
            balanced.indexOf(
              aliases.get(state.selection.mainIndex) ??
                state.selection.mainIndex,
            ),
          ),
        ),
        filter: false,
      }).state
    : state;
  const parked = ordinary.flatMap((id) => [
    state.selection.ranges[id]!.anchor,
    state.selection.ranges[id]!.head,
  ]);
  const built = balanced.length
    ? selectionEditTransaction(selection, "delete", false, parked, plans)
    : {
        transaction: { changes: state.changes([]), selection: state.selection },
        parked,
      };
  if (!built) return null;
  const joined = state.update({ ...built.transaction, filter: false });
  let changes = joined.changes;
  let pending = [...built.parked];
  let rest = joined.state;
  const cursors = new Map(
    balanced.map((id, index) => [id, joined.newSelection.ranges[index]!]),
  );
  for (const [id, original] of aliases) cursors.set(id, cursors.get(original)!);
  for (const [id, anchor] of navigation)
    cursors.set(id, EditorSelection.cursor(joined.changes.mapPos(anchor)));
  // Run ordinary lanes with the existing Unicode/indent-aware state commands.
  for (const [index, id] of ordinary.entries()) {
    const from = pending[index * 2]!;
    const to = pending[index * 2 + 1]!;
    const lane = rest.update({
      selection: EditorSelection.range(from, to),
      filter: false,
    }).state;
    let transaction: Transaction | undefined;
    const target = {
      state: lane,
      dispatch(result: Transaction) {
        transaction = result;
      },
    };
    const cursorEntries = [...cursors.entries()];
    const selected = lane.selection.main.empty
      ? null
      : createSelectionEditWithPositions(lane, "delete", false, [
          ...cursorEntries.map(([, range]) => range.head),
          ...pending,
        ]);
    if (selected)
      transaction = lane.update({ ...selected.transaction, filter: false });
    else if (!(direction < 0 && deleteMarkupBackward(target))) {
      (direction < 0 ? deleteCharBackward : deleteCharForward)(
        target as unknown as import("@codemirror/view").EditorView,
      );
    }
    if (transaction) {
      const applied: Transaction = transaction;
      cursorEntries.forEach(([cursorId, cursor], index) =>
        cursors.set(
          cursorId,
          selected
            ? EditorSelection.cursor(selected.parked[index]!)
            : cursor.map(applied.changes),
        ),
      );
      cursors.set(id, applied.newSelection.main);
      changes = changes.compose(applied.changes);
      pending = selected
        ? [...selected.parked.slice(cursorEntries.length)]
        : pending.map((at) => applied.changes.mapPos(at));
      rest = applied.state;
    } else cursors.set(id, lane.selection.main);
  }
  return {
    changes,
    selection: EditorSelection.create(
      state.selection.ranges.map((_range, id) => cursors.get(id)!),
      state.selection.mainIndex,
    ),
    scrollIntoView: true,
    annotations: isolateHistory.of("full"),
    userEvent: direction < 0 ? "delete.backward" : "delete.forward",
  };
}

/** Balance cross-block lanes; map ordinary caret/source lanes through them. */
export function createSelectionLineBreakTransaction(
  state: EditorState,
): TransactionSpec | null {
  const literal = createLiteralSelectionEdit(
    state,
    "line",
    false,
    (current, edit, boundary, points) =>
      createSelectionEditWithPositions(current, edit, boundary, points) ??
      balancedSelectionEdit(current, edit, boundary, points),
  );
  if (literal) return literal.transaction;
  const container = createContainerLineEdit(state);
  if (container) return container.transaction;
  if (state.selection.ranges.length > 1) {
    const table = createTableSelectionEdit(
      state,
      "line",
      false,
      balancedSelectionEdit,
      (cell, only) => createParagraphBreakTransaction(cell, true, { only }),
    );
    if (table) return table.transaction;
  }
  if (state.readOnly || state.selection.ranges.every((range) => range.empty))
    return null;
  const crossing: number[] = [];
  const ordinary: number[] = [];
  let single: TransactionSpec | null = null;
  for (const [id, range] of state.selection.ranges.entries()) {
    if (range.empty) {
      ordinary.push(id);
      continue;
    }
    const lane = state.update({ selection: range, filter: false }).state;
    const candidate = createSelectionEditTransaction(lane, "line");
    if (candidate) {
      crossing.push(id);
      single = candidate;
    } else ordinary.push(id);
  }
  if (!crossing.length) return null;
  const crossingState = state.update({
    selection: EditorSelection.create(
      crossing.map((id) => state.selection.ranges[id]!),
      Math.max(0, crossing.indexOf(state.selection.mainIndex)),
    ),
    filter: false,
  }).state;
  const parkedPoints = ordinary.flatMap((id) => [
    state.selection.ranges[id]!.anchor,
    state.selection.ranges[id]!.head,
  ]);
  const built =
    crossing.length === 1 && !ordinary.length && single
      ? { transaction: single, parked: [] }
      : !ordinary.length
        ? (() => {
            const transaction = createSelectionEditTransaction(
              crossingState,
              "line",
            );
            return transaction ? { transaction, parked: [] } : null;
          })()
        : createSelectionEditWithPositions(
            crossingState,
            "line",
            false,
            parkedPoints,
          );
  if (!built) return null;
  const split = state.update({ ...built.transaction, filter: false });
  let rest: Transaction | undefined;
  if (ordinary.length) {
    const remaining = split.state.update({
      selection: EditorSelection.create(
        ordinary.map((_id, index) =>
          EditorSelection.range(
            built.parked[index * 2]!,
            built.parked[index * 2 + 1]!,
          ),
        ),
        Math.max(0, ordinary.indexOf(state.selection.mainIndex)),
      ),
      filter: false,
    }).state;
    insertNewlineAndIndent({
      state: remaining,
      dispatch: (transaction) => {
        rest = transaction;
      },
    });
    if (!rest) return null;
  }
  return {
    changes: rest ? split.changes.compose(rest.changes) : split.changes,
    selection: EditorSelection.create(
      state.selection.ranges.map((_range, id) => {
        const crossed = crossing.indexOf(id);
        return crossed < 0
          ? rest!.newSelection.ranges[ordinary.indexOf(id)]!
          : EditorSelection.cursor(
              rest
                ? rest.changes.mapPos(split.newSelection.ranges[crossed]!.head)
                : split.newSelection.ranges[crossed]!.head,
            );
      }),
      state.selection.mainIndex,
    ),
    scrollIntoView: true,
    annotations: isolateHistory.of("full"),
    effects: rest
      ? split.effects
          .map((effect) => effect.map(rest!.changes))
          .filter((effect) => effect !== undefined)
      : split.effects,
    userEvent: "input.newline",
  };
}

type ParagraphBreakOptions = {
  readonly only?: ReadonlySet<number>;
  readonly continueContainers?: boolean;
  readonly lineBreak?: boolean;
  readonly containersOnly?: boolean;
};

/** Split prose without leaving inline-style marks spanning two paragraphs. */
export function createParagraphBreakTransaction(
  state: EditorState,
  nested = false,
  options: ParagraphBreakOptions = {},
): TransactionSpec | null {
  return (
    createParagraphBreakWithPositions(state, nested, options)?.transaction ??
    null
  );
}

function createParagraphBreakWithPositions(
  state: EditorState,
  nested: boolean,
  options: ParagraphBreakOptions,
): {
  readonly transaction: TransactionSpec;
  readonly positions?: readonly number[];
} | null {
  if (state.readOnly) return null;
  if (!nested) {
    const literal = createLiteralSelectionEdit(
      state,
      options.lineBreak ? "line" : "paragraph",
      false,
      (current, edit, boundary, points) =>
        createSelectionEditWithPositions(current, edit, boundary, points) ??
        balancedSelectionEdit(current, edit, boundary, points),
    );
    if (literal) return { transaction: literal.transaction };
  }
  if (!nested && state.selection.ranges.length > 1) {
    const table = createTableSelectionEdit(
      state,
      "paragraph",
      false,
      balancedSelectionEdit,
      (cell, only) => createParagraphBreakTransaction(cell, true, { only }),
    );
    if (table) return { transaction: table.transaction };
  }
  if (!nested && state.selection.ranges.some((range) => !range.empty)) {
    const selection = createSelectionEditTransaction(state, "paragraph");
    if (selection) return { transaction: selection };
  }
  const tree = ensureSyntaxTree(state, state.selection.ranges.at(-1)!.to, 50);
  if (!tree) return null;
  const plans = state.selection.ranges.map((range, id) => ({
    from: range.from,
    to: range.to,
    text:
      options.only && !options.only.has(id)
        ? ""
        : options.lineBreak
          ? "\n"
          : "\n\n",
    tail: 0,
    raw: false,
  }));
  const metadataTails = new Map<
    number,
    { from: number; to: number; insert: Text }
  >();
  const numbering = new Map<
    number,
    { to: number; number: number; count: number }
  >();
  const itemSplits = new Map<number, number>();
  for (let id = 0; id < state.selection.ranges.length; id++) {
    if (options.only && !options.only.has(id)) continue;
    const range = state.selection.ranges[id]!;
    const line = state.doc.lineAt(range.from);
    if (range.empty && !line.text.trim()) continue;
    let node = tree.resolve(
      range.from,
      range.empty && range.from > line.from ? -1 : 1,
    );
    let link: typeof node | null = null;
    for (;;) {
      if (
        ["URL", "LinkTitle", "LinkLabel", "Image", "Escape", "Entity"].includes(
          node.name,
        ) &&
        range.from > node.from &&
        range.from < node.to
      )
        return null;
      if (node.name === "Link") link = node;
      if (
        !node.parent ||
        node.parent.name === "Document" ||
        ((nested || options.continueContainers) && proseNode(node.name))
      )
        break;
      node = node.parent;
    }
    if (!proseNode(node.name)) return null;
    if (range.to > node.to) return null;
    if (
      options.continueContainers &&
      range.empty &&
      lineContentStart(state, line, tree) === line.to &&
      containerBreakText(state, node, "paragraph")
    )
      return null;
    if (options.continueContainers) {
      const task = node.name === "Task" ? node.getChild("TaskMarker") : null;
      const prefix =
        state.doc.sliceString(line.from, node.from) +
        (task ? state.doc.sliceString(task.from, task.to) + " " : "");
      const nextPrefix = nextMarkdownContainerPrefix(prefix);
      const ordered = !options.lineBreak
        ? orderedContainerSiblings(state, node)
        : null;
      const numberOffset = ordered
        ? (numbering.get(ordered.from)?.count ?? 0) +
          (itemSplits.get(ordered.from) ?? 0)
        : 0;
      const containerBreak = containerBreakText(
        state,
        node,
        options.lineBreak ? "line" : "paragraph",
        numberOffset,
      );
      if (options.containersOnly && !containerBreak) return null;
      if (containerBreak || nextPrefix) {
        plans[id]!.text = containerBreak ?? "\n" + nextPrefix;
        plans[id]!.raw = true;
      }
      if (ordered && containerBreak) {
        itemSplits.set(ordered.from, (itemSplits.get(ordered.from) ?? 0) + 1);
        for (const sibling of ordered.siblings)
          numbering.set(sibling.from, {
            to: sibling.to,
            number: sibling.number,
            count: (numbering.get(sibling.from)?.count ?? 0) + 1,
          });
      }
    }
    if (
      protectedMathRanges(state, range.from, range.to, tree).some((math) =>
        range.empty
          ? range.head > math.from && range.head < math.to
          : range.from < math.to && range.to > math.from,
      )
    )
      return null;
    if (/^ATXHeading[1-6]$/u.test(node.name) && range.empty) {
      const edges = contentEdges(state, node.from, node.to);
      if (range.head <= edges.start || range.head >= edges.end) {
        if (options.continueContainers && range.head <= edges.start) continue;
        plans[id]!.from = plans[id]!.to =
          range.head <= edges.start ? node.from : node.to;
        continue;
      }
    }
    if (/^SetextHeading[12]$/u.test(node.name)) {
      const underline = state.doc.lineAt(node.to);
      const titleEnd = underline.from - 1;
      const edges = contentEdges(state, node.from, titleEnd);
      if (range.empty && range.head <= edges.start) {
        plans[id]!.from = plans[id]!.to = node.from;
        continue;
      }
      if (range.empty && range.head >= edges.end) {
        if (range.head > titleEnd && range.head !== node.to) return null;
        plans[id]!.from = plans[id]!.to = node.to;
        // Visible trailing marks still belong to the heading.
        continue;
      } else if (range.to > titleEnd) return null;
      else if (range.from <= edges.start && range.to >= edges.end) {
        plans[id]!.from = node.from;
        plans[id]!.to = node.to;
        continue;
      } else if (range.from > edges.start && !metadataTails.has(titleEnd)) {
        plans[id]!.text =
          "\n" + state.doc.sliceString(underline.from, node.to) + "\n\n";
        plans[id]!.raw = true;
        metadataTails.set(titleEnd, {
          from: titleEnd,
          to: node.to,
          insert: Text.of([""]),
        });
      }
    }
    if (link) {
      const marks = link.getChildren("LinkMark");
      const opening = marks.find(
        (mark) => state.doc.sliceString(mark.from, mark.to) === "[",
      );
      const closing = marks.find(
        (mark) => state.doc.sliceString(mark.from, mark.to) === "]",
      );
      if (!opening || !closing) return null;
      if (range.from >= opening.to && range.to <= closing.from) {
        let first = opening.to;
        let last = closing.from;
        const labelMarks: { from: number; to: number }[] = [];
        tree.iterate({
          from: first,
          to: last,
          enter(mark) {
            if (
              mark.name.endsWith("Mark") &&
              mark.from >= opening.to &&
              mark.to <= closing.from
            )
              labelMarks.push({ from: mark.from, to: mark.to });
          },
        });
        for (const mark of labelMarks)
          if (mark.from <= first && mark.to > first) first = mark.to;
        for (const mark of labelMarks.reverse())
          if (mark.from < last && mark.to >= last) last = mark.from;
        if (range.empty && range.head <= first)
          plans[id]!.from = plans[id]!.to = link.from;
        else if (range.empty && range.head >= last)
          plans[id]!.from = plans[id]!.to = link.to;
        else if (range.from <= first && range.to >= last) {
          plans[id]!.from = link.from;
          plans[id]!.to = link.to;
        } else {
          const target = markdownLinkAtPosition(state, link.from);
          if (!target) return null;
          const oldSuffix = state.doc.sliceString(closing.from, link.to);
          const suffix =
            target.referenceLabel === null
              ? oldSuffix
              : `][${target.referenceLabel.replaceAll("\r\n", "\n")}]`;
          if (suffix !== oldSuffix)
            metadataTails.set(closing.from, {
              from: closing.from,
              to: link.to,
              insert: Text.of(suffix.split("\n")),
            });
          Object.assign(plans[id]!, {
            text: suffix + plans[id]!.text + "[",
            tail: 1,
            raw: true,
          });
        }
      } else if (range.from > link.from && range.from < link.to) return null;
    }
  }
  for (let id = 1; id < plans.length; id++) {
    const previous = plans[id - 1]!;
    const plan = plans[id]!;
    if (plan.from <= previous.to) return null;
  }
  const placeholder = state.changes(
    [
      ...plans.map((plan) => ({
        from: plan.from,
        to: plan.to,
        insert: "x".repeat(plan.text.length),
      })),
      ...metadataTails.values(),
      ...[...numbering].map(([from, entry]) => ({
        from,
        to: entry.to,
        insert: String(entry.number + entry.count),
      })),
    ].sort((a, b) => a.from - b.from),
  );
  // This local parse retains enclosing marks while the renderer splits them.
  // Only the composed result, containing real newlines, is ever dispatched.
  const scaffold = state.update({
    changes: placeholder,
    selection: EditorSelection.create(
      plans.map((plan) => {
        const from = placeholder.mapPos(plan.from, -1);
        return EditorSelection.range(from, from + plan.text.length);
      }),
      state.selection.mainIndex,
    ),
    filter: false,
  });
  const replacements = new Map(
    scaffold.state.selection.ranges.flatMap((_range, id) =>
      options.only && !options.only.has(id)
        ? []
        : [
            [
              id,
              { text: plans[id]!.text, flags: 0, raw: plans[id]!.raw },
            ] as const,
          ],
    ),
  );
  const formatted = formatSelectedTextStyleWithRanges(
    scaffold.state,
    "inlineCode",
    undefined,
    options.only,
    replacements,
  );
  if (!formatted?.transaction.changes) return null;
  const rendered = scaffold.state.update({
    ...formatted.transaction,
    filter: false,
  });
  const positions = formatted.ranges.map(
    (range, id) => range.to - plans[id]!.tail,
  );
  return {
    transaction: {
      changes: scaffold.changes.compose(rendered.changes),
      selection: EditorSelection.create(
        positions.map((at) => EditorSelection.cursor(at)),
        state.selection.mainIndex,
      ),
      scrollIntoView: true,
      annotations: isolateHistory.of("full"),
      userEvent: "input.new-paragraph",
    },
    positions,
  };
}

export const writingParagraphBreaks = Prec.highest(
  keymap.of([
    {
      key: "Enter",
      run(view) {
        if (view.composing) return false;
        const transaction = createParagraphBreakTransaction(view.state, false, {
          continueContainers: true,
        });
        if (!transaction) return false;
        view.dispatch(transaction);
        return true;
      },
      shift(view) {
        if (view.composing) return false;
        const transaction = createSelectionLineBreakTransaction(view.state);
        if (!transaction) return insertNewlineAndIndent(view);
        view.dispatch(transaction);
        return true;
      },
    },
    ...["Backspace", "Delete"].map((key) => ({
      key,
      run(view: import("@codemirror/view").EditorView) {
        if (view.composing) return false;
        const selected = view.state.selection.ranges.every(
          (range) => !range.empty,
        );
        const transaction =
          createSelectionEditTransaction(
            view.state,
            "delete",
            selected ? "input" : false,
          ) ??
          createCaretDeleteTransaction(
            view.state,
            key === "Backspace" ? -1 : 1,
          );
        if (!transaction) return false;
        if (selected) dispatchSelectionDeletion(view, transaction, true);
        else view.dispatch(transaction);
        return true;
      },
    })),
  ]),
);

function outerBlock(state: EditorState, from: number, to: number) {
  if (from < 0 || to > state.doc.length || from >= to) return null;
  const tree = ensureSyntaxTree(state, state.doc.length, 50);
  if (!tree) return null;
  let node = tree.resolve(from, 1);
  const complete = (candidate: typeof node) =>
    candidate.from <= from &&
    candidate.to >= to &&
    ([
      "Table",
      "FencedCode",
      "CodeBlock",
      "Paragraph",
      "Task",
      "HTMLBlock",
      "HorizontalRule",
      "Blockquote",
      "ListItem",
      "BulletList",
      "OrderedList",
    ].includes(candidate.name) ||
      /^(?:ATXHeading[1-6]|SetextHeading[12])$/u.test(candidate.name));
  while (node.parent && !complete(node)) node = node.parent;
  return node.name !== "Document" && node.from <= from && node.to >= to
    ? node
    : null;
}

function contentEdges(
  state: EditorState,
  from: number,
  to: number,
  keepVisibleWhitespace = false,
) {
  let start = from;
  let end = to;
  const marks: { from: number; to: number; name: string }[] = [];
  ensureSyntaxTree(state, to, 50)?.iterate({
    from,
    to,
    enter(child) {
      if (/(?:Mark|URL|LinkTitle|LinkLabel)$/u.test(child.name))
        marks.push({ from: child.from, to: child.to, name: child.name });
    },
  });
  const trimStart = () => {
    while (
      start < end &&
      /[ \t]/u.test(state.doc.sliceString(start, start + 1))
    )
      start++;
  };
  const trimEnd = () => {
    while (end > start && /[ \t]/u.test(state.doc.sliceString(end - 1, end)))
      end--;
  };
  trimStart();
  for (const mark of marks) {
    if (mark.from <= start && mark.to > start) start = mark.to;
    trimStart();
  }
  if (!keepVisibleWhitespace) trimEnd();
  for (const mark of marks.reverse()) {
    const removed = mark.from < end && mark.to >= end;
    if (removed) end = mark.from;
    // Keep visible spaces before the deleted selection. Spaces inside a
    // destination/title suffix are still syntax and must be crossed together
    // with its URL, title and closing parenthesis.
    if (
      !keepVisibleWhitespace ||
      (removed &&
        (["URL", "LinkTitle", "LinkLabel"].includes(mark.name) ||
          (mark.name === "LinkMark" &&
            state.doc.sliceString(mark.from, mark.from + 1) === ")")))
    )
      trimEnd();
  }
  return { start, end: Math.max(start, end) };
}

/** Make a writable paragraph beside a complete block, keeping its neighbours. */
export function createAdjacentParagraphTransaction(
  state: EditorState,
  from: number,
  to: number,
  direction: -1 | 1,
): TransactionSpec | null {
  const block = outerBlock(state, from, to);
  if (!block) return null;
  const continuation = containerBreakText(state, block, "line");
  if (continuation !== null) {
    if (state.readOnly) return null;
    const prefix = continuation.slice(1);
    const insert = "\n" + prefix.trimEnd() + "\n" + prefix;
    const at = direction < 0 ? block.from : block.to;
    return {
      changes: { from: at, insert },
      selection: EditorSelection.cursor(
        direction < 0 ? at : at + insert.length,
      ),
      scrollIntoView: true,
      annotations: isolateHistory.of("full"),
      userEvent: "input.new-paragraph",
    };
  }
  const at = direction < 0 ? block.from : block.to;
  let gap = 0;
  while (gap < 4) {
    const position = direction < 0 ? at - gap - 1 : at + gap;
    if (
      position < 0 ||
      position >= state.doc.length ||
      state.doc.sliceString(position, position + 1) !== "\n"
    )
      break;
    gap++;
  }
  const edge = direction < 0 ? at - gap === 0 : at + gap === state.doc.length;
  const required = edge ? 2 : 4;
  const added = Math.max(0, required - gap);
  if (state.readOnly && added) return null;
  return {
    changes: added ? { from: at, insert: "\n".repeat(added) } : undefined,
    selection: EditorSelection.cursor(direction < 0 ? at + added - 2 : at + 2),
    scrollIntoView: true,
    annotations: isolateHistory.of("full"),
    userEvent: added ? "input.new-paragraph" : "select.adjacent-paragraph",
  };
}

/** Navigate to a neighbouring block; at a document edge, offer a new paragraph. */
export function getBlockBoundaryNeighbour(
  state: EditorState,
  from: number,
  to: number,
  direction: -1 | 1,
) {
  let owner = outerBlock(state, from, to);
  let node: typeof owner = null;
  while (owner && !node) {
    node = direction < 0 ? owner.prevSibling : owner.nextSibling;
    while (node && /Mark$/u.test(node.name))
      node = direction < 0 ? node.prevSibling : node.nextSibling;
    owner = owner.parent;
  }
  if (!node) return null;
  while (
    ["Blockquote", "ListItem", "BulletList", "OrderedList"].includes(node.name)
  ) {
    let child: SyntaxNode | null =
      direction < 0 ? node.lastChild : node.firstChild;
    while (child && /Mark$/u.test(child.name))
      child = direction < 0 ? child.prevSibling : child.nextSibling;
    if (!child) break;
    node = child;
  }
  let start = node.from;
  let end = node.to;
  if (node.name === "FencedCode") {
    const code = node.getChild("CodeText");
    if (code) {
      start = code.from;
      end = code.to;
    } else {
      const first = state.doc.lineAt(node.from);
      start = end = Math.min(node.to, first.to + 1);
    }
  } else {
    if (
      ["Paragraph", "Task"].includes(node.name) &&
      node.to - node.from <= 32768
    ) {
      const tree = ensureSyntaxTree(state, node.to, 50);
      if (!tree) return null;
      const local = readContainerSource(state, tree, node.from, node.to);
      const source = local.source;
      const math = collectMarkdownExtensionRanges(
        source,
        state.facet(editingMarkdownProfile),
      ).find(
        (range) =>
          range.kind === "block-math" &&
          range.from === 0 &&
          range.to === source.length,
      );
      if (math) {
        const opening = /^ {0,3}\$\$[ \t]*(?:\n)?/u.exec(source)!;
        const closing = /(?:\n)?[ \t]*\$\$[ \t]*$/u.exec(source)!;
        start = local.position(opening[0].length);
        end = Math.max(start, local.position(closing.index));
      }
    }
    if (node.name === "Table") {
      const row = direction < 0 ? node.lastChild : node.getChild("TableHeader");
      const cells = row?.getChildren("TableCell");
      const cell = direction < 0 ? cells?.at(-1) : cells?.[0];
      if (cell) {
        start = cell.from;
        end = cell.to;
      }
    }
    ({ start, end } = contentEdges(state, start, end));
  }
  return {
    kind: node.name,
    from: node.from,
    to: node.to,
    anchor: direction < 0 ? end : start,
  };
}

export function createBlockBoundaryNavigation(
  state: EditorState,
  from: number,
  to: number,
  direction: -1 | 1,
): TransactionSpec | null {
  if (!outerBlock(state, from, to)) return null;
  const neighbour = getBlockBoundaryNeighbour(state, from, to, direction);
  if (!neighbour)
    return createAdjacentParagraphTransaction(state, from, to, direction);
  return {
    selection: EditorSelection.cursor(neighbour.anchor),
    scrollIntoView: true,
    userEvent: "select.block-boundary",
  };
}
