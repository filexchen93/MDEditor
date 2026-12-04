import { insertNewlineAndIndent, isolateHistory } from "@codemirror/commands";
import { ensureSyntaxTree } from "@codemirror/language";
import {
  EditorSelection,
  Text,
  type ChangeSet,
  type EditorState,
  type SelectionRange,
  type Transaction,
  type TransactionSpec,
} from "@codemirror/state";
import { collectMarkdownExtensionRanges } from "@mdeditor/markdown";
import { editingMarkdownProfile } from "./editing-context.js";
import { formatSelectedTextStyle } from "./inline-formatting.js";
import {
  parseTableRow,
  readTableSource,
  serializeTableSource,
} from "./table.js";
import type { MappedSelectionEdit } from "./table-selection.js";
import { literalBlockAt, promoteSingleLineMath } from "./literal-block.js";
import { recordLiteralSelection } from "./selection-history.js";
import { containerBreakText } from "./container-prefix.js";
import { readContainerSource } from "./container-source.js";
import { retainedContainerBoundary } from "./container-boundary.js";
import {
  selectionUsesBoundary,
  type SelectionCaret,
} from "./selection-caret.js";

type Node = NonNullable<ReturnType<typeof ensureSyntaxTree>>["topNode"];
type Kind = "paragraph" | "line" | "delete";
type Edges = (
  state: EditorState,
  from: number,
  to: number,
) => { start: number; end: number };
interface Fragment {
  source: string;
  caret: number;
  boundary?: number;
  table: boolean;
}
interface RawBlock {
  node: Node;
  from: number;
  to: number;
  continuation?: string;
  fragment: (at: number, side: -1 | 1) => Fragment | null;
}
interface Built {
  transaction: TransactionSpec;
  boundaries: readonly number[];
}

function rawBlock(
  state: EditorState,
  node: Node,
  edges: Edges,
  tree: NonNullable<ReturnType<typeof ensureSyntaxTree>>,
): RawBlock | null {
  if (
    node.parent?.name !== "Document" &&
    !["FencedCode", "CodeBlock", "Paragraph", "Task", "Table"].includes(
      node.name,
    )
  )
    return null;
  if (node.name === "Table") {
    const transport = readTableSource(state, node.from, node.to),
      model = transport?.model;
    if (!transport || !model) return null;
    const first = state.doc.lineAt(node.from);
    return {
      node,
      from: node.from,
      to: node.to,
      continuation: transport.continuation,
      fragment(at, side) {
        const line = state.doc.lineAt(at);
        const row = line.number - first.number;
        if (row === 1) return null;
        const bodyFrom = transport.lines[row]?.body;
        if (bodyFrom === undefined) return null;
        const cells = parseTableRow(state.doc.sliceString(bodyFrom, line.to));
        const column = cells.findIndex(
          (cell) => at >= bodyFrom + cell.from && at <= bodyFrom + cell.to,
        );
        if (column < 0) return null;
        const cell = cells[column]!;
        const cellFrom = bodyFrom + cell.from;
        const cellTo = bodyFrom + cell.to;
        const a = side < 0 ? at : cellFrom;
        const b = side < 0 ? cellTo : at;
        let content = cell.text;
        let caret = side < 0 ? at - cellFrom : 0;
        if (a < b) {
          const selected = state.update({
            selection: EditorSelection.range(a, b),
            filter: false,
          }).state;
          const spec = formatSelectedTextStyle(
            selected,
            "inlineCode",
            undefined,
            undefined,
            new Map([[0, { text: "", flags: 0 }]]),
          );
          if (!spec?.changes) return null;
          const clipped = selected.update({ ...spec, filter: false });
          const from = clipped.changes.mapPos(cellFrom, -1);
          const to = clipped.changes.mapPos(cellTo, 1);
          content = clipped.state.doc.sliceString(from, to);
          caret = side < 0 ? edges(clipped.state, from, to).end - from : 0;
        }
        const rows = [model.header, ...model.rows].map((values) => [...values]);
        const target = row === 0 ? 0 : row - 1;
        for (let r = 0; r < rows.length; r++)
          for (let c = 0; c < model.header.length; c++) {
            if (
              side < 0
                ? r > target || (r === target && c > column)
                : r < target || (r === target && c < column)
            )
              rows[r]![c] = "";
          }
        rows[target]![column] = content;
        const kept =
          side < 0
            ? rows.slice(0, target + 1)
            : rows.slice(target === 0 ? 0 : target);
        const header =
          side < 0 || target === 0 ? kept[0]! : model.header.map(() => "");
        const body = side < 0 || target === 0 ? kept.slice(1) : kept;
        const preserved =
          side < 0 || target === 0
            ? transport
            : {
                ...transport,
                lines: [
                  ...transport.lines.slice(0, 2),
                  ...transport.lines.slice(row),
                ],
              };
        const source = serializeTableSource(preserved, {
          header,
          alignments: model.alignments,
          rows: body,
        });
        const lines = source.split("\n");
        const targetLine = side < 0 ? row : target === 0 ? 0 : 2;
        const prefix =
          preserved.lines[targetLine]?.prefix ?? preserved.continuation;
        const position =
          prefix.length +
          parseTableRow(lines[targetLine]!.slice(prefix.length))[column]!.from;
        const offset =
          lines
            .slice(0, targetLine)
            .reduce((sum, value) => sum + value.length + 1, 0) + position;
        return {
          source,
          caret: offset + caret,
          boundary: offset + content.length,
          table: true,
        };
      },
    };
  }
  if (node.name === "FencedCode") {
    const opening = state.doc.lineAt(node.from);
    const marks = node.getChildren("CodeMark");
    const mark = marks[0]!;
    const closing =
      marks.length > 1 ? state.doc.lineAt(marks.at(-1)!.from) : null;
    const from = Math.min(node.to, opening.to + 1);
    const to = closing ? Math.max(from, closing.from - 1) : node.to;
    const prefix = state.doc.sliceString(node.from, opening.to) + "\n";
    const continuation =
      containerBreakText(state, node, "line")?.slice(1) ?? "";
    const suffix =
      "\n" +
      (closing ? closing.text : state.doc.sliceString(mark.from, mark.to));
    return {
      node,
      from: node.from,
      to: node.to,
      continuation,
      fragment(at, side) {
        if (at < from || at > to) return null;
        const body =
          side < 0
            ? state.doc.sliceString(from, at)
            : state.doc.sliceString(at, to);
        return {
          source: prefix + (side > 0 ? continuation : "") + body + suffix,
          caret: prefix.length + (side < 0 ? body.length : continuation.length),
          table: false,
        };
      },
    };
  }
  if (node.name === "CodeBlock") {
    const content = node.getChildren("CodeText");
    return {
      node,
      from: node.from,
      to: node.to,
      fragment(at, side) {
        const part = content.find((item) => at >= item.from && at <= item.to);
        if (!part) return null;
        const line = state.doc.lineAt(at);
        const prefix =
          side > 0 && node.parent?.name === "Document"
            ? state.doc.sliceString(line.from, part.from)
            : "";
        const body =
          side < 0
            ? state.doc.sliceString(node.from, at)
            : state.doc.sliceString(at, node.to);
        return {
          source: prefix + body,
          caret: side < 0 ? body.length : prefix.length,
          table: false,
        };
      },
    };
  }
  if (
    ["Paragraph", "Task"].includes(node.name) &&
    node.to - node.from <= 32768
  ) {
    const local = readContainerSource(state, tree, node.from, node.to),
      source = local.source;
    if (!source.includes("$$")) return null;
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
      const from = local.position(opening[0].length),
        to = local.position(closing.index);
      const start = node.name === "Task" ? node.from : local.position(0),
        end = local.position(source.length);
      const continuation =
        containerBreakText(state, node, "line")?.slice(1) ?? "";
      const firstBody = state.doc.lineAt(from);
      const firstBodyFrom = opening[0].includes("\n") ? firstBody.from : from;
      const prefix = state.doc.sliceString(start, firstBodyFrom),
        suffix = state.doc.sliceString(to, end);
      return {
        node,
        from: start,
        to: end,
        continuation,
        fragment(at, side) {
          if (at < from || at > to) return null;
          const body =
            side < 0
              ? state.doc.sliceString(firstBodyFrom, at)
              : state.doc.sliceString(at, to);
          return {
            source: prefix + (side > 0 ? continuation : "") + body + suffix,
            caret:
              prefix.length + (side < 0 ? body.length : continuation.length),
            table: false,
          };
        },
      };
    }
  }
  return null;
}

/** Delimiters and language metadata stay on the ordinary source-editing path. */
export function isLiteralBlockRange(
  state: EditorState,
  range: SelectionRange,
): boolean {
  const first = literalBlockAt(state, range.from),
    last = literalBlockAt(state, range.to, range.empty ? 1 : -1);
  if (first?.node.name === "CodeBlock" && last?.node.name === "CodeBlock")
    return (
      first.from === last.from ||
      Boolean(
        (first.projected && first.from <= last.from && first.to >= last.to) ||
        (last.projected && last.from <= first.from && last.to >= first.to),
      )
    );
  return Boolean(
    first &&
    last &&
    first.node.from === last.node.from &&
    (first.node.name === "CodeBlock" || first.node.to === last.node.to) &&
    (first.singleLineMath ||
      ["FencedCode", "CodeBlock"].includes(first.node.name) ||
      state.doc.lineAt(first.node.from).number !==
        state.doc.lineAt(first.node.to).number),
  );
}

/** Combine literal body edits with balanced prose/cell lanes in one undo step. */
export function createLiteralSelectionEdit(
  state: EditorState,
  kind: Kind,
  boundaryCaret: SelectionCaret,
  balance: (
    state: EditorState,
    kind: Kind,
    boundary: SelectionCaret,
    parked: readonly number[],
  ) => MappedSelectionEdit | null,
  parked: readonly number[] = [],
): MappedSelectionEdit | null {
  if (
    state.readOnly ||
    (state.selection.ranges.length === 1 &&
      state.selection.main.empty &&
      !literalBlockAt(state, state.selection.main.head)?.continuation &&
      !["Paragraph", "Task"].includes(
        literalBlockAt(state, state.selection.main.head)?.node.name ?? "",
      )) ||
    (kind === "delete" && state.selection.ranges.some((range) => range.empty))
  )
    return null;
  const raw: number[] = [],
    ordinary: number[] = [];
  state.selection.ranges.forEach((range, id) =>
    (isLiteralBlockRange(state, range) ? raw : ordinary).push(id),
  );
  if (!raw.length) return null;
  const literal = state.update({
    selection: EditorSelection.create(
      raw.map((id) => state.selection.ranges[id]!),
    ),
    filter: false,
  }).state;
  let applied: Transaction | undefined;
  if (kind === "delete")
    applied = literal.update(literal.replaceSelection(""), { filter: false });
  else if (
    raw.some((id) => {
      const block = literalBlockAt(state, state.selection.ranges[id]!.from);
      return (
        block?.continuation ||
        (block && ["Paragraph", "Task"].includes(block.node.name))
      );
    })
  ) {
    const edits: { from: number; to: number; insert: Text }[] = [];
    for (const range of literal.selection.ranges) {
      const block = literalBlockAt(state, range.from);
      if (
        block &&
        (block.continuation || ["Paragraph", "Task"].includes(block.node.name))
      ) {
        const line = state.doc.lineAt(range.from),
          body = block.prefixes.get(line.from) ?? line.from;
        const indent = /^[ \t]*/u.exec(
          state.doc.sliceString(body, range.from),
        )![0];
        edits.push({
          from: range.from,
          to: range.to,
          insert: Text.of(["", block.continuation + indent]),
        });
      } else {
        const lane = literal.update({ selection: range, filter: false }).state;
        insertNewlineAndIndent({
          state: lane,
          dispatch(tx) {
            tx.changes.iterChanges((from, to, _a, _b, insert) =>
              edits.push({ from, to, insert }),
            );
          },
        });
      }
    }
    applied = literal.update({ changes: edits, filter: false });
  } else
    insertNewlineAndIndent({
      state: literal,
      dispatch(transaction) {
        applied = transaction;
      },
    });
  if (!applied) return null;
  const math = promoteSingleLineMath(
    state,
    stabilizeInsertedCodeFences(state, applied.changes),
  );
  const changes = math.changes;
  const edited = state.update({ changes, filter: false });
  const rawCarets = raw.map((id) =>
    math.originalPosition(state.selection.ranges[id]!.to, 1),
  );
  if (!ordinary.length)
    return {
      transaction: {
        changes,
        effects: recordLiteralSelection.of(),
        selection: EditorSelection.create(
          rawCarets.map((at) => EditorSelection.cursor(at)),
          state.selection.mainIndex,
        ),
        scrollIntoView: true,
        annotations: isolateHistory.of("full"),
        userEvent: kind === "delete" ? "delete.selection" : "input.newline",
      },
      parked: parked.map((at) => math.originalPosition(at, -1)),
    };
  const prose = edited.state.update({
    selection: EditorSelection.create(
      ordinary.map((id) => state.selection.ranges[id]!.map(changes)),
      Math.max(0, ordinary.indexOf(state.selection.mainIndex)),
    ),
    filter: false,
  }).state;
  const built = balance(prose, kind, boundaryCaret, [
    ...rawCarets,
    ...parked.map((at) => math.originalPosition(at, -1)),
  ]);
  if (!built) return null;
  const result = prose.update({ ...built.transaction, filter: false });
  return {
    transaction: {
      changes: changes.compose(result.changes),
      selection: EditorSelection.create(
        state.selection.ranges.map((_range, id) => {
          const index = raw.indexOf(id);
          return index < 0
            ? result.newSelection.ranges[ordinary.indexOf(id)]!
            : EditorSelection.cursor(built.parked[index]!);
        }),
        state.selection.mainIndex,
      ),
      effects: [...result.effects, recordLiteralSelection.of()],
      scrollIntoView: true,
      annotations: isolateHistory.of("full"),
      userEvent: kind === "delete" ? "delete.selection" : "input.newline",
    },
    parked: built.parked.slice(raw.length),
  };
}

/** Retain raw endpoint blocks, delegating prose balancing to the existing path. */
export function createStructuralSelectionEditTransaction(
  state: EditorState,
  kind: Kind,
  boundaryCaret: SelectionCaret,
  base: (state: EditorState) => Built | null,
  paragraph: (
    state: EditorState,
    kind: "paragraph" | "line",
  ) => TransactionSpec | null,
  edges: Edges,
): TransactionSpec | null {
  if (state.readOnly || state.selection.ranges.some((range) => range.empty))
    return null;
  const tree = ensureSyntaxTree(state, state.selection.ranges.at(-1)!.to, 50);
  if (!tree) return null;
  const outer = (at: number, bias: -1 | 1) => {
    let node = tree.resolve(at, bias);
    while (
      node.parent &&
      !["FencedCode", "CodeBlock", "Table", "Paragraph", "Task"].includes(
        node.name,
      ) &&
      !/^(?:ATXHeading[1-6]|SetextHeading[12])$/u.test(node.name)
    )
      node = node.parent;
    if (node.name !== "CodeBlock") {
      let other = tree.resolve(at, bias === 1 ? -1 : 1);
      while (other.parent && other.name !== "CodeBlock") other = other.parent;
      if (other.name === "CodeBlock" && (at === other.from || at === other.to))
        node = other;
    }
    return node;
  };
  const plans = state.selection.ranges.map((range) => {
    const first = outer(range.from, 1);
    const last = outer(range.to, -1);
    if (
      first.from === last.from &&
      first.to === last.to &&
      rawBlock(state, first, edges, tree)
    )
      return null;
    const leftBlock =
      range.from > first.from &&
      (range.from < first.to ||
        (first.name === "CodeBlock" && range.from === first.to))
        ? rawBlock(state, first, edges, tree)
        : null;
    const rightBlock =
      (range.to > last.from ||
        (last.name === "CodeBlock" && range.to === last.from)) &&
      range.to < last.to
        ? rawBlock(state, last, edges, tree)
        : null;
    const left = leftBlock?.fragment(range.from, -1) ?? null;
    const right = rightBlock?.fragment(range.to, 1) ?? null;
    if ((leftBlock && !left) || (rightBlock && !right)) return null;
    return {
      from: left ? leftBlock!.from : range.from,
      to: right ? rightBlock!.to : range.to,
      left,
      right,
      boundary: retainedContainerBoundary(state, first, last, Boolean(right)),
      headingTail:
        left && /^SetextHeading[12]$/u.test(last.name)
          ? {
              at: last.to,
              text:
                "\n" +
                state.doc.sliceString(state.doc.lineAt(last.to).from, last.to),
            }
          : null,
    };
  });
  if (!plans.some((plan) => plan?.left || plan?.right)) return null;
  if (plans.some((plan) => !plan)) return null;
  const expanded = state.update({
    selection: EditorSelection.create(
      plans.map((plan) => EditorSelection.range(plan!.from, plan!.to)),
      state.selection.mainIndex,
    ),
    filter: false,
  }).state;
  if (expanded.selection.ranges.length !== plans.length) return null;
  const built = base(expanded);
  if (!built) return null;
  const deleted = expanded.update({ ...built.transaction, filter: false });
  const inserts = plans
    .flatMap((plan, id) => {
      const at = built.boundaries[id]!;
      const blockGap = plan!.boundary.gap + plan!.boundary.prefix;
      const prefix = plan!.right && !plan!.left ? blockGap : "";
      const following = deleted.state.doc.sliceString(
        at,
        Math.min(at + 2, deleted.state.doc.length),
      );
      const gap =
        plan!.left && (plan!.right || (following && following[0] !== "\n"))
          ? blockGap
          : "";
      const source =
        prefix + (plan!.left?.source ?? "") + gap + (plan!.right?.source ?? "");
      return [
        { from: at, insert: Text.of(source.split("\n")) },
        ...(plan!.headingTail
          ? [
              {
                from: deleted.changes.mapPos(plan!.headingTail.at, 1),
                insert: Text.of(plan!.headingTail.text.split("\n")),
              },
            ]
          : []),
      ];
    })
    .sort((a, b) => a.from - b.from);
  const insertion = deleted.state.changes(inserts);
  const carets = plans.map((plan, id) => {
    const at = built.boundaries[id]!;
    if (plan!.left)
      return EditorSelection.cursor(
        insertion.mapPos(at, -1) +
          (selectionUsesBoundary(
            state,
            state.selection.ranges[id]!.from,
            boundaryCaret,
          )
            ? (plan!.left.boundary ?? plan!.left.caret)
            : plan!.left.caret),
      );
    return EditorSelection.cursor(
      insertion.mapPos(
        selectionUsesBoundary(
          state,
          state.selection.ranges[id]!.from,
          boundaryCaret,
        )
          ? at
          : deleted.newSelection.ranges[id]!.head,
        -1,
      ),
    );
  });
  const retained = deleted.state.update({
    changes: insertion,
    selection: EditorSelection.create(carets, state.selection.mainIndex),
    filter: false,
  });
  let changes = deleted.changes.compose(retained.changes);
  let effects = deleted.effects
    .map((effect) => effect.map(retained.changes))
    .filter((effect) => effect !== undefined);
  let current = retained.state;
  if (kind !== "delete") {
    const ordinary = plans.flatMap((plan, id) =>
      plan!.left?.table ? [] : [id],
    );
    const breaks = current.changes(
      current.selection.ranges.flatMap((range, id) =>
        plans[id]!.left?.table ? [{ from: range.head, insert: "<br>" }] : [],
      ),
    );
    current = current.update({
      changes: breaks,
      selection: EditorSelection.create(
        current.selection.ranges.map((range, id) =>
          EditorSelection.cursor(
            breaks.mapPos(range.head, -1) + (plans[id]!.left?.table ? 4 : 0),
          ),
        ),
        state.selection.mainIndex,
      ),
      filter: false,
    }).state;
    changes = changes.compose(breaks);
    effects = effects
      .map((effect) => effect.map(breaks))
      .filter((effect) => effect !== undefined);
    if (ordinary.length) {
      const all = current.selection;
      current = current.update({
        selection: EditorSelection.create(
          ordinary.map((id) => all.ranges[id]!),
          Math.max(0, ordinary.indexOf(all.mainIndex)),
        ),
        filter: false,
      }).state;
      let newline: Transaction | undefined;
      const spec = paragraph(current, kind);
      if (spec) newline = current.update({ ...spec, filter: false });
      else
        insertNewlineAndIndent({
          state: current,
          dispatch(transaction) {
            newline = transaction;
          },
        });
      if (!newline) return null;
      effects = effects
        .map((effect) => effect.map(newline!.changes))
        .filter((effect) => effect !== undefined)
        .concat(newline.effects);
      changes = changes.compose(newline.changes);
      current = newline.state.update({
        selection: EditorSelection.create(
          all.ranges.map((range, id) => {
            const index = ordinary.indexOf(id);
            return index < 0
              ? range.map(newline!.changes)
              : newline!.newSelection.ranges[index]!;
          }),
          all.mainIndex,
        ),
        filter: false,
      }).state;
    }
  }
  return {
    changes,
    effects,
    selection: current.selection,
    scrollIntoView: true,
    annotations: isolateHistory.of("full"),
    userEvent:
      kind === "delete"
        ? "delete.selection"
        : kind === "paragraph"
          ? "input.new-paragraph"
          : "input.newline",
  };
}

/** Literal bodies have their own syntax and must not receive text-style escapes. */
export function isLiteralBlockCaret(state: EditorState, at: number): boolean {
  return Boolean(
    literalBlockAt(state, at, at > state.doc.lineAt(at).from ? -1 : 1),
  );
}

export function isTableBlockCaret(state: EditorState, at: number): boolean {
  let node = ensureSyntaxTree(
    state,
    Math.min(state.doc.length, at + 1),
    50,
  )?.resolve(at, 1);
  while (node?.parent && node.name !== "Table") node = node.parent;
  return node?.name === "Table";
}

/** Grow fences around newly inserted closing runs without changing code text. */
export function stabilizeInsertedCodeFences(
  state: EditorState,
  changes: ChangeSet,
): ChangeSet {
  let risky = false;
  changes.iterChanges((from, to, _newFrom, _newTo, inserted) => {
    const text = inserted.toString();
    if (/[`~]/u.test(text) || to > from) risky = true;
    // Replacement or deletion can join existing fragments into a closer.
    const prefix = state.doc.sliceString(state.doc.lineAt(from).from, from);
    const suffix = state.doc.sliceString(to, state.doc.lineAt(to).to);
    const closer = /^ {0,3}(`{3,}|~{3,})[ \t]*$/u;
    if (
      closer.test(
        prefix + text.split("\n")[0] + (inserted.lines === 1 ? suffix : ""),
      ) ||
      (inserted.lines > 1 && closer.test(text.split("\n").at(-1)! + suffix))
    )
      risky = true;
  });
  if (!risky) return changes;
  const tree = ensureSyntaxTree(state, state.doc.length, 50);
  if (!tree) return changes;
  const candidate = state.update({ changes, filter: false }).state;
  const fences = new Map<
    number,
    { node: Node; length: number; character: string }
  >();
  changes.iterChanges((from, to, newFrom, newTo) => {
    let node = tree.resolve(from, from < state.doc.length ? 1 : -1);
    while (node.parent && node.name !== "FencedCode") node = node.parent;
    if (node.name !== "FencedCode") return;
    const marks = node.getChildren("CodeMark");
    if (marks.length < 2) return;
    const first = state.doc.lineAt(node.from);
    const last = state.doc.lineAt(marks.at(-1)!.from);
    if (from <= first.to || to > last.from - 1) return;
    const mark = marks[0]!;
    const transport = literalBlockAt(state, from, 1, true);
    const character = state.doc.sliceString(mark.from, mark.from + 1);
    const entry = fences.get(node.from) ?? {
      node,
      length: mark.to - mark.from,
      character,
    };
    const start = changes.mapPos(first.to + 1, -1);
    const end = changes.mapPos(last.from - 1, 1);
    const prefixes = new Map(
      [...(transport?.prefixes ?? [])].map(([at, body]) => [
        changes.mapPos(at, -1),
        state.doc.sliceString(at, body),
      ]),
    );
    for (
      let number = candidate.doc.lineAt(newFrom).number;
      number <= candidate.doc.lineAt(newTo).number;
      number++
    ) {
      const line = candidate.doc.line(number);
      if (line.from < start || line.from > end) continue;
      const prefix = prefixes.get(line.from) ?? transport?.continuation ?? "";
      const body = line.text.startsWith(prefix)
        ? line.text.slice(prefix.length)
        : line.text;
      const run = /^ {0,3}(`{3,}|~{3,})[ \t]*$/u.exec(body)?.[1];
      if (run?.[0] === character)
        entry.length = Math.max(entry.length, run.length + 1);
    }
    fences.set(node.from, entry);
  });
  const edits = [...fences.values()].flatMap(({ node, length, character }) =>
    node
      .getChildren("CodeMark")
      .filter((mark) => length > mark.to - mark.from)
      .map((mark) => ({
        from: changes.mapPos(mark.from, -1),
        to: changes.mapPos(mark.to, 1),
        insert: character.repeat(length),
      })),
  );
  return edits.length ? changes.compose(candidate.changes(edits)) : changes;
}
