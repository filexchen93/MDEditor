import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import {
  EditorSelection,
  Facet,
  Text,
  type EditorState,
  type SelectionRange,
  type TransactionSpec,
} from "@codemirror/state";
import { decodeImageAttribute } from "@mdeditor/markdown";
import { protectedMathRanges } from "./editing-context.js";
import { lineContentStart } from "./container-prefix.js";
import { footnoteMarkers } from "./footnote-markers.js";

export const textStyleBits = {
  bold: 1,
  italic: 2,
  strikethrough: 4,
  inlineCode: 8,
  underline: 16,
  highlight: 32,
  superscript: 64,
  subscript: 128,
} as const;
export type TextStyle = keyof typeof textStyleBits;
const bits = textStyleBits;
export const textStyleNodeBits = {
  StrongEmphasis: bits.bold,
  Emphasis: bits.italic,
  Strikethrough: bits.strikethrough,
  Underline: bits.underline,
  Highlight: bits.highlight,
  SuperscriptTag: bits.superscript,
  SubscriptTag: bits.subscript,
} as const;
const styles = textStyleNodeBits;
export const allTextStyleBits = Object.values(bits).reduce(
  (all, bit) => all | bit,
  0,
);
// An empty HTML comment separates adjacent delimiter runs without adding text.
export const inlineStyleBoundary = "<!---->";
/** Preserve GFM transport when balancing an internally isolated cell. */
export const inlineTableCell = Facet.define<boolean, boolean>({
  combine: (values) => values.some(Boolean),
});
type Node = ReturnType<ReturnType<typeof syntaxTree>["resolveInner"]>;
export function isInlineStyleBoundary(
  state: EditorState,
  at: number,
  tree: ReturnType<typeof syntaxTree> = syntaxTree(state),
): boolean {
  let escapes = 0;
  for (
    let index = at - 1;
    index >= 0 && state.doc.sliceString(index, index + 1) === "\\";
    index--
  )
    escapes++;
  if (escapes % 2) return false;
  let node = tree.resolve(at, 1);
  for (;;) {
    if (
      [
        "InlineCode",
        "FencedCode",
        "CodeBlock",
        "HTMLBlock",
        "HTMLTag",
        "Image",
        "URL",
        "LinkTitle",
        "Autolink",
        "LinkReference",
        "HorizontalRule",
        "Escape",
      ].includes(node.name)
    )
      return false;
    if (!node.parent) return true;
    node = node.parent;
  }
}
interface Span {
  from: number;
  to: number;
}
interface Piece extends Span {
  text: string;
  flags: number;
  raw: boolean;
  atomic: boolean;
  literal: boolean;
  tableInput?: boolean;
  tableBreaks?: readonly number[];
  tableCell: boolean;
  atomName?: string;
  selected: number[];
}

/** Only editable inline content participates, even in whole-document selections. */
function contentSpans(
  state: EditorState,
  range: SelectionRange,
  tree: ReturnType<typeof syntaxTree>,
  math: readonly Span[],
): Span[] {
  const spans: Span[] = [];
  const first = state.doc.lineAt(range.from).number;
  const last = state.doc.lineAt(
    range.to > range.from && range.to === state.doc.lineAt(range.to).from
      ? range.to - 1
      : range.to,
  ).number;
  const add = (from: number, to: number) => {
    from = Math.max(from, range.from);
    to = Math.min(to, range.to);
    for (const span of math) {
      if (span.to <= from) continue;
      if (span.from >= to) break;
      if (from < span.from) spans.push({ from, to: span.from });
      from = Math.max(from, span.to);
    }
    if (from < to) spans.push({ from, to });
  };
  for (let number = first; number <= last; number++) {
    const line = state.doc.line(number);
    const bodyFrom = lineContentStart(state, line, tree);
    let node = tree.resolve(bodyFrom, 1);
    let code = false;
    let table = false;
    for (;;) {
      code ||= [
        "FencedCode",
        "CodeBlock",
        "HTMLBlock",
        "LinkReference",
      ].includes(node.name);
      table ||= node.name === "Table";
      if (!node.parent) break;
      node = node.parent;
    }
    if (code) continue;
    if (table) {
      tree.iterate({
        from: line.from,
        to: line.to,
        enter(node) {
          if (node.name !== "TableCell") return;
          const text = state.doc.sliceString(node.from, node.to);
          add(
            node.from + text.length - text.trimStart().length,
            node.to - (text.length - text.trimEnd().length),
          );
          return false;
        },
      });
    } else {
      const prefix = bodyFrom - line.from;
      let end = line.to;
      tree.iterate({
        from: line.from,
        to: line.to,
        enter(node) {
          if (node.name === "HeaderMark" && node.from > line.from + prefix)
            end = Math.min(end, node.from);
        },
      });
      add(line.from + prefix, end);
    }
  }
  return spans;
}

function intersects(a: Span, b: Span) {
  return a.from < b.to && a.to > b.from;
}

/** Rewrite complete enclosing styles/links, so partial toggles never cross marks. */
export function formatSelectedTextStyle(
  ...args: Parameters<typeof formatSelectedTextStyleWithRanges>
): TransactionSpec | null {
  return formatSelectedTextStyleWithRanges(...args)?.transaction ?? null;
}

/** Retain lane identity before CodeMirror merges coincident selection ranges. */
export function formatSelectedTextStyleWithRanges(
  state: EditorState,
  command: TextStyle | "clearStyles",
  apply?: boolean,
  only?: ReadonlySet<number>,
  replacements?: ReadonlyMap<
    number,
    {
      text: string;
      flags: number;
      tableInput?: boolean;
      tableBreaks?: readonly number[];
      raw?: boolean;
    }
  >,
): {
  readonly transaction: TransactionSpec;
  readonly ranges: readonly SelectionRange[];
} | null {
  const tree = ensureSyntaxTree(
    state,
    Math.max(...state.selection.ranges.map((range) => range.to)),
    50,
  );
  // An unfinished tree cannot safely distinguish code and reference definitions
  // from editable text. Let the editor's background parser finish first.
  if (!tree)
    return {
      transaction: { selection: state.selection },
      ranges: state.selection.ranges,
    };
  const math = protectedMathRanges(
    state,
    state.selection.ranges[0]!.from,
    state.selection.ranges.at(-1)!.to,
    tree,
  );
  const selectedNotes = replacements
    ? []
    : footnoteMarkers(
        state,
        state.selection.ranges[0]!.from,
        state.selection.ranges.at(-1)!.to,
        tree,
      );
  const selected = state.selection.ranges.map((range, index) =>
    !range.empty && (!only || only.has(index))
      ? contentSpans(state, range, tree, math)
      : [],
  );
  const eligible = selected.flatMap((spans, id) =>
    spans.map((span) => ({ ...span, id })),
  );
  const overlapping = (from: number, to: number) => {
    let low = 0;
    let high = eligible.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (eligible[middle]!.to <= from) low = middle + 1;
      else high = middle;
    }
    const result: typeof eligible = [];
    for (
      let index = low;
      index < eligible.length && eligible[index]!.from < to;
      index++
    )
      result.push(eligible[index]!);
    return result;
  };
  const scopes = selected
    .flat()
    .map((span) => {
      const scope = { ...span };
      let changed = true;
      while (changed) {
        changed = false;
        for (const note of selectedNotes) {
          if (
            intersects(scope, note) &&
            (note.from < scope.from || note.to > scope.to)
          ) {
            scope.from = Math.min(scope.from, note.from);
            scope.to = Math.max(scope.to, note.to);
            changed = true;
          }
        }
        tree.iterate({
          from: Math.max(0, scope.from - 1),
          to: Math.min(state.doc.length, scope.to + 1),
          enter(node) {
            if (
              !(
                node.name in styles ||
                ["Link", "InlineCode", "Autolink", "Escape", "Entity"].includes(
                  node.name,
                )
              ) ||
              !(
                intersects(scope, node) ||
                (node.name in styles &&
                  (scope.from === node.to || scope.to === node.from))
              )
            )
              return;
            if (node.from < scope.from || node.to > scope.to) {
              scope.from = Math.min(scope.from, node.from);
              scope.to = Math.max(scope.to, node.to);
              changed = true;
            }
          },
        });
      }
      let escapeStart = scope.from;
      while (
        escapeStart > 0 &&
        state.doc.sliceString(escapeStart - 1, escapeStart) === "\\"
      )
        escapeStart--;
      if ((scope.from - escapeStart) % 2) scope.from = escapeStart;
      return scope;
    })
    .sort((a, b) => a.from - b.from);
  const merged: Span[] = [];
  for (const scope of scopes) {
    const previous = merged.at(-1);
    if (previous && scope.from <= previous.to)
      previous.to = Math.max(previous.to, scope.to);
    else merged.push(scope);
  }
  const groups = merged.map((scope) => {
    const notes = replacements
      ? []
      : footnoteMarkers(state, scope.from, scope.to, tree);
    const pieces: Piece[] = [];
    const add = (
      from: number,
      to: number,
      flags: number,
      raw = false,
      atomic = false,
      literal = false,
      atomName?: string,
    ) => {
      from = Math.max(from, scope.from);
      to = Math.min(to, scope.to);
      if (from >= to) return;
      let ancestor = tree.resolve(from, 1);
      let tableCell = state.facet(inlineTableCell);
      for (;;) {
        tableCell ||= ancestor.name === "TableCell";
        if (!ancestor.parent) break;
        ancestor = ancestor.parent;
      }
      const cuts = new Set([from, to]);
      const candidates = raw ? [] : overlapping(from, to);
      if (!raw && !atomic)
        for (const span of candidates) {
          if (span.from > from && span.from < to) cuts.add(span.from);
          if (span.to > from && span.to < to) cuts.add(span.to);
        }
      const sorted = [...cuts].sort((a, b) => a - b);
      for (let index = 1; index < sorted.length; index++) {
        const start = sorted[index - 1]!;
        const end = sorted[index]!;
        pieces.push({
          from: start,
          to: end,
          text: literal
            ? state.doc.sliceString(start, end).replaceAll("\n", " ")
            : state.doc.sliceString(start, end),
          flags,
          raw,
          atomic,
          literal,
          atomName:
            tableCell &&
            atomName === "Escape" &&
            state.doc.sliceString(start, end) === "\\|"
              ? "TablePipe"
              : atomName,
          tableCell,
          selected: raw
            ? []
            : [
                ...new Set(
                  candidates
                    .filter((span) =>
                      intersects(span, { from: start, to: end }),
                    )
                    .map((span) => span.id),
                ),
              ],
        });
      }
    };
    const gap = (from: number, to: number, flags: number, literal = false) => {
      if (from >= to) return;
      if (literal) {
        add(from, to, flags, false, false, true);
        return;
      }
      const protectedSpans = math.filter((span) =>
        intersects(span, { from, to }),
      );
      if (protectedSpans.length) {
        let start = from;
        for (const span of protectedSpans) {
          gap(start, Math.max(start, span.from), flags);
          add(Math.max(start, span.from), Math.min(to, span.to), 0, true);
          start = Math.min(to, span.to);
        }
        gap(start, to, flags);
        return;
      }
      const plain = (start: number, end: number) => {
        let copied = start;
        for (const match of state.doc
          .sliceString(start, end)
          .matchAll(/<!---->|\n/gu)) {
          const at = start + match.index;
          add(copied, at, flags);
          if (match[0] === "\n") add(at, at + 1, 0, true);
          copied = at + match[0].length;
        }
        add(copied, end, flags);
      };
      let copied = from;
      for (const note of notes) {
        if (note.from < copied || note.to > to) continue;
        plain(copied, note.from);
        add(note.from, note.to, flags, false, true, false, "FootnoteMarker");
        copied = note.to;
      }
      plain(copied, to);
    };
    const visit = (node: Node, flags: number) => {
      if (!intersects(scope, node)) return;
      if (math.some((span) => span.from <= node.from && span.to >= node.to)) {
        add(node.from, node.to, 0, true);
        return;
      }
      const style = styles[node.name as keyof typeof styles];
      if (style) {
        const opening = node.firstChild;
        const closing = node.lastChild;
        if (opening && closing) {
          const literal =
            (style === bits.superscript || style === bits.subscript) &&
            opening.to - opening.from === 1;
          let start = opening.to;
          for (
            let child = opening.nextSibling;
            child && child.from < closing.from;
            child = child.nextSibling
          ) {
            gap(start, child.from, flags | style, literal);
            visit(child, flags | style);
            start = child.to;
          }
          gap(start, closing.from, flags | style, literal);
          return;
        }
      }
      // Link destinations and titles form one source suffix. Whitespace between
      // them must survive replacements that select visible label text.
      if (node.name === "Link") {
        const note = notes.find(
          (span) => span.from === node.from && span.to <= node.to,
        );
        if (note) {
          add(note.from, note.to, flags, false, true, false, "FootnoteMarker");
          gap(note.to, node.to, flags);
          return;
        }
        const marks = node.getChildren("LinkMark");
        const opening = marks.find(
          (mark) => state.doc.sliceString(mark.from, mark.to) === "[",
        );
        const closing = marks.find(
          (mark) => state.doc.sliceString(mark.from, mark.to) === "]",
        );
        if (opening && closing) {
          add(opening.from, opening.to, 0, true);
          let start = opening.to;
          for (
            let child = opening.nextSibling;
            child && child.from < closing.from;
            child = child.nextSibling
          ) {
            gap(start, child.from, flags);
            visit(child, flags);
            start = child.to;
          }
          gap(start, closing.from, flags);
          add(closing.from, node.to, 0, true);
          return;
        }
      }
      if (
        node.name === "InlineCode" &&
        (command === "inlineCode" || command === "clearStyles" || replacements)
      ) {
        const opening = node.firstChild;
        const closing = node.lastChild;
        if (opening && closing) {
          let from = opening.to;
          let to = closing.from;
          const text = state.doc.sliceString(from, to).replaceAll("\n", " ");
          if (text.startsWith(" ") && text.endsWith(" ") && text.trim()) {
            from++;
            to--;
          }
          let start = from;
          let parent: Node | null = node;
          let table = state.facet(inlineTableCell);
          while (parent) {
            table ||= parent.name === "TableCell";
            parent = parent.parent;
          }
          // A GFM pipe escape belongs to table transport even inside code.
          // Keep the pair intact when a partial selection touches either byte.
          if (table)
            for (const match of state.doc
              .sliceString(from, to)
              .matchAll(/\\\|/gu)) {
              const at = from + match.index;
              add(start, at, flags | 8, false, false, true);
              add(at, at + 2, flags | 8, false, true, false, "TablePipe");
              start = at + 2;
            }
          add(start, to, flags | 8, false, false, true);
          return;
        }
      }
      if (["InlineCode", "Autolink", "Escape", "Entity"].includes(node.name)) {
        add(node.from, node.to, flags, false, true, false, node.name);
        return;
      }
      if (
        node.name === "HTMLTag" &&
        /^<br\s*\/?\s*>$/iu.test(state.doc.sliceString(node.from, node.to))
      ) {
        let parent = node.parent;
        while (parent && parent.name !== "TableCell") parent = parent.parent;
        if (parent || state.facet(inlineTableCell)) {
          add(node.from, node.to, flags, false, true, false, "TableBreak");
          return;
        }
      }
      if (
        /(?:Mark|URL|LinkTitle|LinkLabel)$/u.test(node.name) ||
        [
          "Image",
          "HTMLTag",
          "HTMLBlock",
          "LinkReference",
          "FencedCode",
          "CodeBlock",
          "HorizontalRule",
        ].includes(node.name)
      ) {
        add(node.from, node.to, 0, true);
        return;
      }
      let start = Math.max(scope.from, node.from);
      for (let child = node.firstChild; child; child = child.nextSibling) {
        if (!intersects(scope, child)) continue;
        gap(start, child.from, flags);
        visit(child, flags);
        start = child.to;
      }
      gap(start, Math.min(scope.to, node.to), flags);
    };
    let root = tree.resolve(scope.from, 1);
    while (root.parent && (root.from > scope.from || root.to < scope.to))
      root = root.parent;
    visit(root, 0);
    return { scope, pieces };
  });
  const bit = command === "clearStyles" ? allTextStyleBits : bits[command];
  const affected = groups
    .flatMap((group) => group.pieces)
    .filter(
      (piece) =>
        piece.atomName !== "FootnoteMarker" &&
        piece.selected.length &&
        (command === "inlineCode" || command === "clearStyles"
          ? piece.text.length
          : piece.text.trim()),
    );
  if (!affected.length)
    return {
      transaction: { selection: state.selection },
      ranges: state.selection.ranges,
    };
  if (
    !replacements &&
    apply !== undefined &&
    affected.every((piece) => Boolean(piece.flags & bit) === apply)
  )
    return {
      transaction: { selection: state.selection },
      ranges: state.selection.ranges,
    };
  const remove =
    apply === undefined
      ? affected.every((piece) => (piece.flags & bit) !== 0)
      : !apply;
  for (const { pieces } of groups)
    for (const piece of pieces)
      if (piece.selected.length && piece.atomName !== "FootnoteMarker")
        if (replacements) {
          const id = piece.selected[0]!;
          const replacement = replacements.get(id);
          if (replacement) {
            const range = state.selection.ranges[id]!;
            piece.text = replacement.text.slice(
              piece.from - range.from,
              piece.to - range.from,
            );
            piece.flags = replacement.flags;
            piece.literal = true;
            piece.raw = replacement.raw ?? false;
            piece.tableInput = replacement.tableInput;
            piece.tableBreaks = replacement.tableBreaks
              ?.map((at) => at - (piece.from - range.from))
              .filter((at) => at >= 0 && at + 4 <= piece.text.length);
          }
        } else piece.flags = remove ? piece.flags & ~bit : piece.flags | bit;
  const selectionBounds = state.selection.ranges.map(() => ({
    from: Infinity,
    to: -Infinity,
  }));
  const carets: (number | undefined)[] = state.selection.ranges.map(
    () => undefined,
  );
  let shift = 0;
  const changes = groups.map(({ scope, pieces: originalPieces }) => {
    const pieces = originalPieces.flatMap((piece) => {
      if (piece.raw || !(piece.flags & 8) || !piece.tableBreaks?.length)
        return [piece];
      const parts: Piece[] = [];
      let start = 0;
      for (const at of piece.tableBreaks) {
        if (start < at)
          parts.push({
            ...piece,
            from: piece.from + start,
            to: piece.from + at,
            text: piece.text.slice(start, at),
          });
        parts.push({
          ...piece,
          from: piece.from + at,
          to: piece.from + at + 4,
          text: "<br>",
          raw: true,
          flags: 0,
        });
        start = at + 4;
      }
      if (start < piece.text.length)
        parts.push({
          ...piece,
          from: piece.from + start,
          text: piece.text.slice(start),
        });
      return parts;
    });
    let insert = "";
    let previousFlags = 0;
    const record = (
      piece: Piece,
      position: (offset: number, end: boolean) => number,
    ) => {
      state.selection.ranges.forEach((range, id) => {
        if (
          range.empty &&
          carets[id] === undefined &&
          range.head >= piece.from &&
          range.head <= piece.to
        )
          carets[id] =
            scope.from +
            shift +
            position(range.head - piece.from, range.head === piece.to);
      });
      const ids = new Set(piece.selected);
      if (only)
        state.selection.ranges.forEach((range, id) => {
          if (!only.has(id) && !range.empty && intersects(range, piece))
            ids.add(id);
        });
      for (const id of ids) {
        const range = state.selection.ranges[id]!;
        const wholePipe =
          piece.atomName === "TablePipe" ||
          (piece.tableCell &&
            piece.atomName === "Entity" &&
            Boolean(piece.flags & 8));
        const start = wholePipe
          ? 0
          : Math.max(range.from, piece.from) - piece.from;
        const end = wholePipe
          ? piece.to - piece.from
          : Math.min(range.to, piece.to) - piece.from;
        const bounds = selectionBounds[id]!;
        bounds.from = Math.min(
          bounds.from,
          scope.from + shift + position(start, false),
        );
        bounds.to = Math.max(
          bounds.to,
          scope.from + shift + position(end, true),
        );
      }
    };
    for (let index = 0; index < pieces.length;) {
      const piece = pieces[index]!;
      if (piece.raw) {
        const offset = insert.length;
        record(piece, (position) => offset + position);
        insert += piece.text;
        previousFlags = 0;
        index++;
        continue;
      }
      const run: Piece[] = [piece];
      index++;
      while (
        index < pieces.length &&
        !pieces[index]!.raw &&
        pieces[index]!.flags === piece.flags
      )
        run.push(pieces[index++]!);
      const rendered = run.map((part) => {
        const code = Boolean(part.flags & 8);
        if (part.atomName === "Escape" && part.text === "\\ ")
          return {
            part,
            text: " ",
            map: (position: number) => (position > 0 ? 1 : 0),
          };
        if (
          code &&
          (part.atomName === "Escape" || part.atomName === "Entity")
        ) {
          const visible =
            part.atomName === "Escape"
              ? part.text.slice(1)
              : (decodeImageAttribute(part.text) ?? part.text);
          const text = part.tableCell
            ? visible.replaceAll("|", "\\|")
            : visible;
          return {
            part,
            text,
            map: (position: number) => (position <= 0 ? 0 : text.length),
          };
        }
        const pattern = code
          ? null
          : part.literal
            ? /[!-/:-@[-`{-~]/gu
            : part.flags & bits.highlight
              ? /[\\*_~`[\]=]/gu
              : part.flags
                ? /[\\*_~`[\]]/gu
                : pieces[index]?.flags && !pieces[index]?.raw
                  ? /\\$/gu
                  : null;
        let escapes =
          part.atomic || !pattern
            ? []
            : [...part.text.matchAll(pattern)].map((match) => match.index);
        // Cell input has already escaped pipes and encoded line breaks. Keep
        // that transport syntax instead of escaping it as literal user text.
        if (part.tableInput) {
          const transport = [...part.text.matchAll(/\\\||<br>/gu)];
          escapes = escapes.filter(
            (at) =>
              !transport.some(
                (match) =>
                  at >= match.index && at < match.index + match[0].length,
              ),
          );
        }
        let text = "";
        let copied = 0;
        for (const at of escapes) {
          text += part.text.slice(copied, at) + "\\" + part.text[at];
          copied = at + 1;
        }
        text += part.text.slice(copied);
        const map = (position: number) => {
          let low = 0;
          let high = escapes.length;
          while (low < high) {
            const middle = (low + high) >>> 1;
            if (escapes[middle]! < position) low = middle + 1;
            else high = middle;
          }
          return position + low;
        };
        return { part, text, map };
      });
      const text = rendered.map((part) => part.text).join("");
      const code = Boolean(piece.flags & 8);
      const leading = code ? 0 : text.length - text.trimStart().length;
      const trailing = code
        ? 0
        : Math.min(text.length - leading, text.length - text.trimEnd().length);
      const flags = code || text.trim() ? piece.flags : 0;
      const stars = flags & 3;
      let longest = 0;
      if (code)
        for (const match of text.matchAll(/`+/gu))
          longest = Math.max(longest, match[0].length);
      const fence = code ? "`".repeat(longest + 1) : "";
      const padding =
        code &&
        (text.startsWith("`") ||
          text.endsWith("`") ||
          (text.startsWith(" ") && text.endsWith(" ") && text.trim()))
          ? " "
          : "";
      const mark =
        (flags & 16 ? "<u>" : "") +
        (flags & bits.superscript ? "<sup>" : "") +
        (flags & bits.subscript ? "<sub>" : "") +
        (flags & bits.highlight ? "==" : "") +
        (flags & 4 ? "~~" : "") +
        "*".repeat(stars === 3 ? 3 : stars === 1 ? 2 : stars === 2 ? 1 : 0) +
        fence +
        padding;
      const close =
        padding +
        fence +
        "*".repeat(stars === 3 ? 3 : stars === 1 ? 2 : stars === 2 ? 1 : 0) +
        (flags & 4 ? "~~" : "") +
        (flags & bits.highlight ? "==" : "") +
        (flags & bits.subscript ? "</sub>" : "") +
        (flags & bits.superscript ? "</sup>" : "") +
        (flags & 16 ? "</u>" : "");
      const combinedStrike =
        ((flags & 4) !== 0 && stars !== 0) || (code && (flags & 7) !== 0);
      const punctuation = (character: string) =>
        /[\p{P}\p{S}]/u.test(character);
      const word = (character: string) =>
        character !== "" && !/\s/u.test(character) && !punctuation(character);
      const firstCharacter = (value: string) => /^./su.exec(value)?.[0] ?? "";
      const lastCharacter = (value: string) => /.$/su.exec(value)?.[0] ?? "";
      const before =
        lastCharacter(insert) ||
        lastCharacter(
          state.doc.sliceString(Math.max(0, scope.from - 2), scope.from),
        );
      if (
        flags & bits.highlight &&
        !leading &&
        (before === "=" || previousFlags & bits.highlight)
      )
        insert += inlineStyleBoundary;
      if (
        (flags & 15) !== 0 &&
        !leading &&
        ((previousFlags & 15) !== 0 ||
          (word(before) &&
            (combinedStrike ||
              punctuation(firstCharacter(text.slice(leading))))))
      )
        insert += inlineStyleBoundary;
      const start = insert.length;
      insert +=
        text.slice(0, leading) +
        mark +
        text.slice(leading, text.length - trailing) +
        close +
        (trailing ? text.slice(-trailing) : "");
      let offset = 0;
      for (const { part, text: partText, map } of rendered) {
        const pieceOffset = offset;
        record(part, (position, end) => {
          const at = pieceOffset + map(position);
          return (
            start +
            at +
            (at > leading || (at === leading && !end) ? mark.length : 0) +
            (at > text.length - trailing ? close.length : 0)
          );
        });
        offset += partText.length;
      }
      previousFlags = trailing ? 0 : flags;
      const next =
        firstCharacter(pieces[index]?.text ?? "") ||
        firstCharacter(
          state.doc.sliceString(
            scope.to,
            Math.min(state.doc.length, scope.to + 2),
          ),
        );
      if (flags & bits.highlight && !trailing && next === "=") {
        insert += inlineStyleBoundary;
        previousFlags = 0;
      }
      if (
        (flags & 15) !== 0 &&
        !trailing &&
        word(next) &&
        (combinedStrike || punctuation(lastCharacter(text)))
      ) {
        insert += inlineStyleBoundary;
        previousFlags = 0;
      }
    }
    const change = {
      from: scope.from,
      to: scope.to,
      insert: Text.of(insert.split("\n")),
    };
    shift += insert.length - (scope.to - scope.from);
    return change;
  });
  const mapped = state.changes(changes);
  const ranges = state.selection.ranges.map((range, id) => {
    if (range.empty && carets[id] !== undefined)
      return EditorSelection.cursor(carets[id], range.assoc);
    const bounds = selectionBounds[id]!;
    if (!Number.isFinite(bounds.from)) return range.map(mapped);
    return range.anchor <= range.head
      ? EditorSelection.range(bounds.from, bounds.to)
      : EditorSelection.range(bounds.to, bounds.from);
  });
  return {
    transaction: {
      changes: mapped,
      selection: EditorSelection.create(ranges, state.selection.mainIndex),
    },
    ranges,
  };
}
