import { ensureSyntaxTree } from "@codemirror/language";
import { syntaxTreeAt } from "./syntax-context.js";
import { isolateHistory } from "@codemirror/commands";
import {
  countColumn,
  EditorSelection,
  type EditorState,
  type TransactionSpec,
} from "@codemirror/state";
import { findDocumentInformationHeader } from "@mdeditor/markdown";
import { containerBreakText } from "./container-prefix.js";
import {
  editingMarkdownProfile,
  protectedMathRanges,
} from "./editing-context.js";

type Tree = NonNullable<ReturnType<typeof ensureSyntaxTree>>;
type Node = Tree["topNode"];
interface Target {
  readonly node: Node | null;
  readonly line: number;
  readonly at: number;
  readonly level: number;
  readonly marks?: readonly { readonly from: number; readonly to: number }[];
}
interface Edit {
  readonly from: number;
  readonly to: number;
  readonly insert: string;
}

/** Resolve only leading container syntax, never scan all inline descendants. */
function bodyStart(state: EditorState, tree: Tree, number: number) {
  const line = state.doc.line(number);
  let at = line.from + /^[\t ]*/u.exec(line.text)![0].length;
  while (at < line.to) {
    const node = tree.resolve(at, 1);
    if (
      node.from < line.from ||
      !["QuoteMark", "ListMark", "TaskMarker"].includes(node.name)
    )
      break;
    at = node.to;
    while (at < line.to && /[\t ]/u.test(state.sliceDoc(at, at + 1))) at++;
  }
  return at;
}

function targets(state: EditorState, tree: Tree): Target[];
function targets(
  state: EditorState,
  tree: Tree,
  bounded: true,
): Target[] | null;
function targets(
  state: EditorState,
  tree: Tree,
  bounded = false,
): Target[] | null {
  if (bounded) {
    let lines = 0,
      characters = 0;
    for (const range of state.selection.ranges) {
      const first = state.doc.lineAt(range.from),
        last = state.doc.lineAt(
          !range.empty && range.to === state.doc.lineAt(range.to).from
            ? range.to - 1
            : range.to,
        );
      lines += last.number - first.number + 1;
      characters += last.to - first.from;
      if (lines > 512 || characters > 32768) return null;
    }
  }
  const found = new Map<string, Target>();
  const profile = state.facet(editingMarkdownProfile);
  const firstLine = state.doc.line(1);
  const hasHeader =
    profile.features.frontMatter &&
    firstLine.length === 3 &&
    firstLine.text === "---";
  const header = hasHeader
    ? findDocumentInformationHeader(
        bounded
          ? state.sliceDoc(0, Math.min(state.doc.length, 65536))
          : state.doc.toString(),
      )
    : null;
  if (bounded && hasHeader && !header && state.doc.length > 65536) return null;
  const math = protectedMathRanges(
    state,
    Math.min(...state.selection.ranges.map((range) => range.from)),
    Math.max(...state.selection.ranges.map((range) => range.to)),
    tree,
  ).filter(
    (range) =>
      state.sliceDoc(range.from, Math.min(range.from + 2, range.to)) === "$$",
  );
  for (const range of state.selection.ranges) {
    const first = state.doc.lineAt(range.from).number;
    const last = state.doc.lineAt(
      !range.empty && range.to === state.doc.lineAt(range.to).from
        ? range.to - 1
        : range.to,
    ).number;
    for (let number = first; number <= last; number++) {
      const line = state.doc.line(number),
        at = bodyStart(state, tree, number);
      if (header && line.from < header.to) continue;
      if (math.some((range) => range.from <= at && range.to >= at)) continue;
      let node: Node | null = tree.resolve(
        at,
        at === line.to && at > line.from ? -1 : 1,
      );
      while (node) {
        if (
          [
            "FencedCode",
            "CodeBlock",
            "Table",
            "HTMLBlock",
            "Task",
            "LinkReference",
          ].includes(node.name)
        )
          break;
        const heading = /^(ATXHeading|SetextHeading)([1-6])$/u.exec(node.name);
        if (heading) {
          found.set(`heading:${node.from}`, {
            node,
            line: state.doc.lineAt(node.from).number,
            at: node.from,
            level: Number(heading[2]),
          });
          break;
        }
        if (node.name === "Paragraph" && node.from <= at && node.to >= at) {
          if (
            (profile.features.footnotes &&
              /^\[\^[^\]]+\]:/u.test(state.sliceDoc(node.from, node.to))) ||
            (profile.features.tableOfContents &&
              /^\[toc\][\t ]*$/iu.test(state.sliceDoc(at, line.to)))
          )
            break;
          // The host grammar leaves tab-separated ATX prefixes in Paragraph.
          // Recognize their CommonMark marker only inside this parsed prose.
          const source = state.sliceDoc(at, line.to);
          const opening = /^(#{1,6})(?:[\t ]+|$)/u.exec(source);
          if (opening) {
            const closing = /[\t ]+(#+)[\t ]*$/u.exec(source);
            const marks = [{ from: at, to: at + opening[1]!.length }];
            if (closing) {
              const from = at + closing.index + closing[0].indexOf("#");
              marks.push({ from, to: from + closing[1]!.length });
            }
            found.set(`line:${line.from}`, {
              node,
              line: number,
              at,
              level: opening[1]!.length,
              marks,
            });
          } else if (at < line.to)
            found.set(`line:${line.from}`, {
              node,
              line: number,
              at,
              level: 0,
            });
          break;
        }
        if (
          !node.parent &&
          at === line.to &&
          line.length <= 3 &&
          (range.empty || first === last)
        )
          found.set(`line:${line.from}`, {
            node: null,
            line: number,
            at,
            level: 0,
          });
        node = node.parent;
      }
    }
  }
  return [...found.values()];
}

type HeadingLevelAvailability = {
  readonly promote: boolean;
  readonly demote: boolean;
};
const availabilityCache = new WeakMap<
  EditorState,
  { tree: Tree; value: HeadingLevelAvailability }
>();

/** Reuse parsed targets without forcing parsing or scanning an unbounded selection.
 * Unknown large ranges remain available; the command planner is authoritative. */
export function getHeadingLevelAvailability(
  state: EditorState,
): HeadingLevelAvailability {
  if (state.readOnly) return { promote: false, demote: false };
  const tree = syntaxTreeAt(state, state.selection.ranges.at(-1)!.to),
    cached = availabilityCache.get(state);
  if (cached?.tree === tree) return cached.value;
  const selected = targets(state, tree, true);
  const value =
    selected === null
      ? { promote: true, demote: true }
      : {
          promote: selected.some((target) => target.level > 1),
          demote: selected.some(
            (target) => target.level > 0 && target.level < 6,
          ),
        };
  availabilityCache.set(state, { tree, value });
  return value;
}

function setextEdits(
  state: EditorState,
  tree: Tree,
  target: Target,
  level: number,
): Edit[] {
  const node = target.node!,
    mark = node.getChild("HeaderMark")!;
  if (level === 1 || level === 2) {
    const insert = (level === 1 ? "=" : "-").repeat(mark.to - mark.from);
    return state.sliceDoc(mark.from, mark.to) === insert
      ? []
      : [{ from: mark.from, to: mark.to, insert }];
  }
  const underline = state.doc.lineAt(mark.from),
    last = state.doc.line(underline.number - 1);
  const edits: Edit[] = [{ from: last.to, to: underline.to, insert: "" }];
  if (level === 0) return edits;
  edits.push({
    from: node.from,
    to: node.from,
    insert: "#".repeat(level) + " ",
  });
  const breaks: { from: number; to: number }[] = [];
  tree.iterate({
    from: node.from,
    to: last.to,
    enter(part) {
      if (part.name === "HardBreak")
        breaks.push({ from: part.from, to: part.to });
    },
  });
  for (let number = target.line + 1; number < underline.number; number++) {
    const previous = state.doc.line(number - 1),
      at = bodyStart(state, tree, number);
    const hard = breaks.find(
      (part) => part.from <= previous.to && part.to >= previous.to,
    );
    edits.push({
      from: hard?.from ?? previous.to,
      to: at,
      insert: hard ? "<br>" : " ",
    });
  }
  return edits;
}

/** Change parsed heading markers once per target, retaining each source range. */
export function createHeadingFormattingTransaction(
  state: EditorState,
  requested: number | "promote" | "demote",
): TransactionSpec | null {
  if (state.readOnly) return null;
  const end = Math.max(...state.selection.ranges.map((range) => range.to));
  const tree = ensureSyntaxTree(state, Math.min(state.doc.length, end + 1), 50);
  if (!tree) return null;
  const selected = targets(state, tree);
  const relative = typeof requested === "string";
  const absoluteLevel =
    typeof requested !== "number"
      ? 0
      : requested > 0 &&
          selected.length > 0 &&
          selected.every((target) => target.level === requested)
        ? 0
        : requested;
  const edits: Edit[] = [];
  for (const target of selected) {
    // Relative changes reorganize headings without turning intervening prose
    // into headings. Endpoints retain their level rather than removing content.
    if (relative && target.level === 0) continue;
    const level = relative
      ? Math.max(
          1,
          Math.min(6, target.level + (requested === "promote" ? -1 : 1)),
        )
      : absoluteLevel;
    if (relative && level === target.level) continue;
    if (target.node?.name.startsWith("SetextHeading")) {
      edits.push(...setextEdits(state, tree, target, level));
      continue;
    }
    if (target.level > 0) {
      const marks = target.marks ?? target.node!.getChildren("HeaderMark"),
        opening = marks[0]!;
      if (level > 0) {
        if (level !== target.level || target.marks) {
          let to = opening.to;
          if (target.marks)
            while (
              to < state.doc.line(target.line).to &&
              /[\t ]/u.test(state.sliceDoc(to, to + 1))
            )
              to++;
          edits.push({
            from: opening.from,
            to,
            insert: "#".repeat(level) + (target.marks ? " " : ""),
          });
        }
      } else {
        const line = state.doc.line(target.line);
        let to = opening.to;
        while (to < line.to && /[\t ]/u.test(state.sliceDoc(to, to + 1))) to++;
        edits.push({ from: opening.from, to, insert: "" });
        const closing = marks[1];
        if (closing) {
          let from = closing.from;
          while (from > to && /[\t ]/u.test(state.sliceDoc(from - 1, from)))
            from--;
          edits.push({ from, to: closing.to, insert: "" });
        }
      }
    } else if (level > 0) {
      const line = state.doc.line(target.line),
        actual = state.sliceDoc(line.from, target.at);
      const continuation =
        target.node && target.line > state.doc.lineAt(target.node.from).number
          ? containerBreakText(state, target.node, "line")?.slice(1)
          : null;
      const expectedQuotes = continuation?.split(">").length ?? 1;
      const missingContainer =
        continuation &&
        (actual.split(">").length < expectedQuotes ||
          countColumn(actual, 4) < countColumn(continuation, 4));
      edits.push({
        from: missingContainer ? line.from : target.at,
        to: target.at,
        insert:
          (missingContainer ? continuation : "") + "#".repeat(level) + " ",
      });
    }
  }
  if (!edits.length) return null;
  const changes = state.changes(
    edits.sort((a, b) => a.from - b.from || a.to - b.to),
  );
  const ranges = state.selection.ranges.map((range) => {
    const from = changes.mapPos(range.from, 1),
      to = Math.max(from, changes.mapPos(range.to, range.empty ? 1 : -1));
    return range.anchor <= range.head
      ? EditorSelection.range(from, to)
      : EditorSelection.range(to, from);
  });
  return {
    changes,
    selection: EditorSelection.create(ranges, state.selection.mainIndex),
    annotations: isolateHistory.of("full"),
    scrollIntoView: true,
    userEvent: `input.format.${relative ? `${requested}Heading` : requested === 0 ? "paragraph" : `heading${requested}`}`,
  };
}
