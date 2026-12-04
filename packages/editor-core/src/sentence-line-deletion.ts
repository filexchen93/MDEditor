import { isolateHistory } from "@codemirror/commands";
import { ensureSyntaxTree } from "@codemirror/language";
import { EditorSelection, Text, type EditorState } from "@codemirror/state";
import { lineContentStart } from "./container-prefix.js";
import { protectedMathRanges } from "./editing-context.js";
import { literalBlockAt, promoteSingleLineMath } from "./literal-block.js";
import {
  createSelectionInputTransaction,
  selectionInputEnabled,
} from "./selection-input.js";
import { recordLiteralSelection } from "./selection-history.js";
import { prepareTableKeyboardCommand } from "./table-keyboard.js";
import { typingStyleState } from "./typing-style.js";
import type { WordDeletionPlan } from "./word-editing.js";

type Tree = NonNullable<ReturnType<typeof ensureSyntaxTree>>;
type Node = Tree["topNode"];
type Span = { from: number; to: number };
type Removal = Span & {
  anchor?: number;
  balance?: boolean;
  literalStart?: number;
  prose?: boolean;
};
const segmenter = new Intl.Segmenter(undefined, { granularity: "sentence" });
const prose = new Set(["Paragraph", "Task"]);
const hidden = new Set([
  "EmphasisMark",
  "StrikethroughMark",
  "UnderlineMark",
  "SuperscriptTagMark",
  "SubscriptTagMark",
  "HighlightMark",
  "QuoteMark",
  "TaskMarker",
  "HardBreak",
]);
const atoms = new Set([
  "InlineCode",
  "Link",
  "Image",
  "Autolink",
  "URL",
  "HTMLTag",
  "Entity",
  "Escape",
]);
const styles = new Set([
  "StrongEmphasis",
  "Emphasis",
  "Strikethrough",
  "Underline",
  "SuperscriptTag",
  "SubscriptTag",
  "Highlight",
]);

function sentenceProjection(state: EditorState, tree: Tree, node: Node) {
  const from = Math.min(
    node.to,
    Math.max(
      node.from,
      lineContentStart(state, state.doc.lineAt(node.from), tree),
    ),
  );
  const source = state.sliceDoc(from, node.to);
  const masks: (Span & {
    fill: string;
    capitalized?: boolean;
    terminal?: string;
  })[] = [];
  const wrappers: (Span & { bodyFrom: number; bodyTo: number })[] = [];
  tree.iterate({
    from,
    to: node.to,
    enter(part) {
      if (part.from < from || part.to > node.to) return;
      if (atoms.has(part.name) || hidden.has(part.name)) {
        const labelEnd =
          part.name === "Link"
            ? part.node
                .getChildren("LinkMark")
                .find((mark) => state.sliceDoc(mark.from, mark.to) === "]")
                ?.from
            : undefined;
        const label =
          labelEnd === undefined ? "" : state.sliceDoc(part.from + 1, labelEnd);
        const terminal = /[.!?。！？](?=[*_~+]*[’”"'）)」』]*[ \t]*$)/u.exec(
          label,
        )?.[0];
        masks.push({
          from: part.from,
          to: part.to,
          fill: atoms.has(part.name) ? "a" : " ",
          capitalized: /^\p{Lu}$/u.test(label.match(/\p{L}/u)?.[0] ?? ""),
          ...(terminal ? { terminal } : {}),
        });
        return false;
      }
      if (!styles.has(part.name)) return;
      const opening = part.node.firstChild;
      const closing = part.node.lastChild;
      if (opening && closing)
        wrappers.push({
          from: part.from,
          to: part.to,
          bodyFrom: opening.to,
          bodyTo: closing.from,
        });
    },
  });
  if (source.includes("$"))
    for (const math of protectedMathRanges(state, from, node.to, tree))
      if (math.from >= from && math.to <= node.to)
        masks.push({ ...math, fill: "a" });

  let cursor = from;
  const pieces: string[] = [];
  for (const mask of masks.sort((a, b) => a.from - b.from || b.to - a.to)) {
    if (mask.to <= cursor) continue;
    if (mask.from > cursor) pieces.push(state.sliceDoc(cursor, mask.from));
    const count = mask.to - Math.max(cursor, mask.from);
    const start = mask.capitalized && mask.from >= cursor ? "A" : "";
    pieces.push(
      start +
        mask.fill.repeat(count - start.length - (mask.terminal ? 1 : 0)) +
        (mask.terminal ?? ""),
    );
    cursor = mask.to;
  }
  pieces.push(state.sliceDoc(cursor, node.to));
  // A soft Markdown line ending is a space in the paragraph, not a sentence break.
  const text = pieces
    .join("")
    .replaceAll("\n", " ")
    .replace(
      /\b(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|vs|cf|e\.g|i\.e)\.(?=\s+\p{L})/giu,
      (abbreviation) => abbreviation.replaceAll(".", "·"),
    )
    .replace(/\b(?:[A-Z]\.)+[A-Z]\.(?=\s+\p{Ll})/gu, (initials) =>
      initials.replaceAll(".", "·"),
    )
    // A period and a separating space can start a sentence even when it
    // begins with a lowercase letter. Keep every projected UTF-16 offset.
    .replace(
      /\.(\s+)(\p{Ll})/gu,
      (_, gap: string, letter: string) =>
        "." + gap + "A".padEnd(letter.length, " "),
    );
  return {
    from,
    text,
    segments: segmenter.segment(text),
    wrappers: wrappers.reverse(),
  };
}

function proseRemoval(
  state: EditorState,
  tree: Tree,
  node: Node,
  position: number,
  projection: ReturnType<typeof sentenceProjection>,
): Removal | null {
  const { from: body, text, segments, wrappers } = projection;
  let offset = Math.max(0, Math.min(text.length - 1, position - body));
  if (/\s/u.test(text[offset] ?? "")) {
    const next = text.slice(offset).search(/\S/u);
    if (next >= 0) offset += next;
  }
  const segment = segments.containing(offset);
  if (!segment?.segment.trim()) return null;
  let from =
    body +
    segment.index +
    segment.segment.length -
    segment.segment.trimStart().length;
  let to = body + segment.index + segment.segment.trimEnd().length;

  // Include delimiters only when their entire visible content is deleted.
  for (const wrapper of wrappers) {
    if (wrapper.bodyFrom > to || wrapper.bodyTo < from) continue;
    if (
      !text
        .slice(wrapper.bodyFrom - body, Math.max(wrapper.bodyFrom, from) - body)
        .trim() &&
      !text
        .slice(Math.min(wrapper.bodyTo, to) - body, wrapper.bodyTo - body)
        .trim()
    ) {
      from = Math.min(from, wrapper.from);
      to = Math.max(to, wrapper.to);
    }
  }

  const startLine = state.doc.lineAt(from);
  const endLine = state.doc.lineAt(to);
  const contentStart = Math.max(body, lineContentStart(state, startLine, tree));
  const following = state.sliceDoc(to, Math.min(node.to, endLine.to));
  const preceding = state.sliceDoc(contentStart, from);
  const firstOnLine = preceding.trim() === "";
  if (!following.trim() && firstOnLine && endLine.to < node.to) {
    const nextLine = state.doc.line(endLine.number + 1);
    to = Math.min(node.to, lineContentStart(state, nextLine, tree));
  } else if (
    !following.trim() &&
    firstOnLine &&
    startLine.number > state.doc.lineAt(body).number
  ) {
    from = state.doc.line(startLine.number - 1).to;
  } else if (
    following.trim() &&
    !wrappers.some((scope) => scope.bodyTo === to)
  ) {
    to += /^[ \t]*/u.exec(following)![0].length;
  } else if (!firstOnLine) {
    from -= /[ \t]*$/u.exec(preceding)![0].length;
  }

  // The shared Markdown cut planner rebuilds the retained fragments when
  // just one of a pair of delimiters would otherwise be removed.
  const balance = wrappers.some((scope) => {
    const opening = from <= scope.from && scope.from < to;
    const closing = from < scope.to && scope.to <= to;
    return opening !== closing;
  });
  return from < to ? { from, to, balance, prose: true } : null;
}

/** A physical row edit that keeps the body's opening and closing boundaries. */
function bodyLineRemoval(
  state: EditorState,
  first: number,
  last: number,
  lineNumber: number,
  from: number,
  to: number,
): Removal | null {
  const line = state.doc.line(lineNumber);
  if (lineNumber < first || lineNumber > last) return null;
  if (first === last) return from < to ? { from, to } : null;
  if (lineNumber < last)
    return { from: line.from, to: line.to + 1, anchor: line.to + 1 };
  const previous = state.doc.line(lineNumber - 1);
  return { from: previous.to, to: line.to, anchor: previous.to };
}

function findOwner(tree: Tree, position: number) {
  for (const side of [1, -1] as const)
    for (
      let node: Node | null = tree.resolve(position, side);
      node;
      node = node.parent
    )
      if (
        prose.has(node.name) ||
        ["Table", "FencedCode", "CodeBlock"].includes(node.name)
      )
        return node;
  return null;
}

function physicalLineRemoval(state: EditorState, number: number): Removal {
  const line = state.doc.line(number);
  if (number < state.doc.lines) return { from: line.from, to: line.to + 1 };
  return {
    from: number > 1 ? state.doc.line(number - 1).to : line.from,
    to: line.to,
  };
}

function isEmptyListItem(tree: Tree, line: Span): boolean {
  let empty = false;
  tree.iterate({
    from: line.from,
    to: line.to,
    enter(part) {
      if (
        part.name !== "ListItem" ||
        part.from < line.from ||
        part.to > line.to
      )
        return;
      const marker = part.node.firstChild;
      if (marker?.name === "ListMark" && !marker.nextSibling) empty = true;
    },
  });
  return empty;
}

function directRemoval(
  state: EditorState,
  plans: readonly (Removal | null)[],
  literalPrefixes: ReadonlyMap<number, { to: number; text: string }>,
) {
  const selected = plans.flatMap((plan) =>
    plan ? [EditorSelection.range(plan.from, plan.to)] : [],
  );
  if (!selected.length)
    return { changes: state.changes([]), carets: state.selection.ranges };

  const ranges: Span[] = [];
  for (const { from, to } of EditorSelection.create(selected).ranges) {
    const previous = ranges.at(-1);
    if (previous?.to === from) previous.to = to;
    else ranges.push({ from, to });
  }
  const retainedPrefixes = new Set<number>();
  const changes = state.changes(
    ranges.map(({ from, to }) => {
      const body = literalPrefixes.get(from);
      if (body?.to !== to) return { from, to };
      // An entirely emptied literal body still needs its continuation prefix.
      retainedPrefixes.add(from);
      return { from, to, insert: body.text };
    }),
  );
  const edit = promoteSingleLineMath(state, changes);
  const carets = state.selection.ranges.map((range, index) => {
    const plan = plans[index];
    if (!plan) return range.map(edit.changes);
    return EditorSelection.cursor(
      plan.literalStart !== undefined && retainedPrefixes.has(plan.literalStart)
        ? edit.originalPosition(plan.literalStart, 1)
        : edit.originalPosition(plan.anchor ?? plan.from, -1),
    );
  });
  return { changes: edit.changes, carets };
}

export function prepareSentenceLineDeletion(
  state: EditorState,
): WordDeletionPlan {
  const typing = state.field(typingStyleState, false);
  if (
    state.readOnly ||
    typing?.composing ||
    typing?.ending ||
    !state.doc.length
  )
    return { status: "none" };
  const explicit = state.selection.ranges.some((range) => !range.empty);
  const upto = Math.min(
    state.doc.length,
    state.selection.ranges.at(-1)!.to + 1,
  );
  const tree = ensureSyntaxTree(state, upto, 25);
  if (!tree) return { status: "pending" };

  if (!explicit && state.selection.ranges.length === 1) {
    const table = prepareTableKeyboardCommand(state, "deleteRow");
    if (table)
      return table.transaction.changes
        ? { status: "ready", semantic: false, transaction: table.transaction }
        : { status: "none" };
  }

  const projections = new Map<number, ReturnType<typeof sentenceProjection>>();
  const literalPrefixes = new Map<number, { to: number; text: string }>();
  const plans = state.selection.ranges.map((range): Removal | null => {
    if (explicit)
      return range.empty ? null : { from: range.from, to: range.to };
    const line = state.doc.lineAt(range.head);
    const at = Math.max(range.head, lineContentStart(state, line, tree));
    const literal = literalBlockAt(state, at);
    if (literal) {
      const first = state.doc.lineAt(literal.from);
      const last = state.doc.lineAt(literal.to);
      if (line.number === first.number && first.number < last.number) {
        const prefix = state.sliceDoc(
          first.from,
          literal.prefixes.get(first.from) ?? first.from,
        );
        if (prefix)
          literalPrefixes.set(first.from, { to: last.to, text: prefix });
      }
      const removal = bodyLineRemoval(
        state,
        first.number,
        last.number,
        line.number,
        Math.max(literal.from, literal.prefixes.get(line.from) ?? line.from),
        Math.min(literal.to, line.to),
      );
      return removal?.anchor === undefined
        ? removal
        : {
            ...removal,
            literalStart: first.from,
            anchor: lineContentStart(
              state,
              state.doc.lineAt(removal.anchor),
              tree,
            ),
          };
    }
    const owner = findOwner(tree, at);
    if (owner && prose.has(owner.name)) {
      // Delimiter lines belong to the formula, never to the surrounding prose.
      if (
        protectedMathRanges(state, at, at, tree).some(
          (span) =>
            state.sliceDoc(span.from, span.from + 2) === "$$" &&
            span.from <= at &&
            at <= span.to,
        )
      )
        return null;
      let projection = projections.get(owner.from);
      if (!projection) {
        projection = sentenceProjection(state, tree, owner);
        projections.set(owner.from, projection);
      }
      return proseRemoval(state, tree, owner, at, projection);
    }
    if (owner?.name === "Table") {
      const first = state.doc.lineAt(owner.from).number + 2;
      const last = state.doc.lineAt(owner.to).number;
      if (line.number < first || line.number > last) return null;
      return physicalLineRemoval(state, line.number);
    }
    if (!owner && at === line.to && isEmptyListItem(tree, line))
      return physicalLineRemoval(state, line.number);
    // Keep the sole separator between two ordinary paragraphs.
    if (!owner && !line.text.trim()) {
      const before = line.number > 1 ? state.doc.line(line.number - 1) : null;
      const after =
        line.number < state.doc.lines ? state.doc.line(line.number + 1) : null;
      if (
        (!after && before) ||
        (after && (!before || !before.text.trim() || !after.text.trim()))
      )
        return physicalLineRemoval(state, line.number);
    }
    return null;
  });
  if (!plans.some((plan) => plan !== null)) return { status: "none" };

  if (
    (explicit && state.facet(selectionInputEnabled)) ||
    plans.some((plan) => plan?.balance)
  ) {
    if (!ensureSyntaxTree(state, state.doc.length, 25))
      return { status: "pending" };
    // Balance prose independently of literal rows. Treating the two as a
    // single styled selection could remove container prefixes from a fence.
    const raw = directRemoval(
      state,
      plans.map((plan) => (!explicit && !plan?.prose ? plan : null)),
      literalPrefixes,
    );
    const selection = EditorSelection.create(
      plans.map((plan, index) =>
        plan && (explicit || plan.prose)
          ? EditorSelection.range(
              raw.changes.mapPos(plan.from, 1),
              raw.changes.mapPos(plan.to, -1),
            )
          : raw.carets[index]!,
      ),
      state.selection.mainIndex,
    );
    const prepared = state.update({
      changes: raw.changes,
      selection,
      filter: false,
    }).state;
    const transaction = createSelectionInputTransaction(
      prepared,
      selection.ranges.map(() => Text.empty),
      "cut",
    );
    if (transaction?.changes)
      return {
        status: "ready",
        semantic: true,
        transaction: {
          ...transaction,
          changes: raw.changes.compose(prepared.changes(transaction.changes)),
          annotations: isolateHistory.of("full"),
          scrollIntoView: true,
        },
      };
    if (!explicit) return { status: "none" };
  }

  const edit = directRemoval(state, plans, literalPrefixes);
  return {
    status: "ready",
    semantic: false,
    transaction: {
      changes: edit.changes,
      selection: EditorSelection.create(edit.carets, state.selection.mainIndex),
      effects: recordLiteralSelection.of(),
      annotations: isolateHistory.of("full"),
      userEvent: "delete.sentenceOrLine",
      scrollIntoView: true,
    },
  };
}
