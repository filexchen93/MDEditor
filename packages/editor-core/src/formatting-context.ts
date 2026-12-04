import { syntaxTreeAt } from "./syntax-context.js";
import type { MarkdownAlertKind } from "@mdeditor/markdown";
import type { EditorState } from "@codemirror/state";
import type { MarkdownFormatCommand } from "./formatting.js";
import { isInlineStyleBoundary } from "./inline-formatting.js";
import {
  footnoteMarkers,
  startsWithFootnoteReference,
} from "./footnote-markers.js";
import { caretStyleFlags, typingStyleBits } from "./typing-style.js";
import { protectedMathRanges } from "./editing-context.js";
import { getListIndentAvailability } from "./list-indent.js";
import { canInsertHardBreak } from "./hard-break.js";
import { canFormatInlineMath } from "./inline-math-format.js";
import { canConvertSelectionToTable } from "./table-from-text.js";
import { canResizeTable } from "./table-resize.js";
import { canEditCodeFenceInfo } from "./code-language.js";
import { hasImageAtSelection } from "./image-editing.js";
import { mathBlockAtSelection } from "./math-block-editing.js";
import { alertAtSelection } from "./alert-editing.js";
import { codeBlockAt } from "./code-copy.js";
import { canReadDiagram } from "./diagram-editing.js";
import { canReadFormula } from "./formula-editing.js";
import { canAutoIndentCode } from "./code-indent.js";
import { listItemActionsAtSelection } from "./block-move.js";
import { getManualCodeIndentationAvailability } from "./manual-code-indent.js";
import { getTaskStatusAvailability } from "./task-status.js";
import { getHeadingLevelAvailability } from "./heading-format.js";
import {
  getTableFormattingFeedback,
  type TableAlignmentFeedback,
  type TableEditAvailability,
  type TableCellOwner,
} from "./table.js";

export type FormatActivity = boolean | "mixed";
export interface MarkdownFormattingContext {
  readonly heading: number | "mixed";
  readonly headingAdjustment?: {
    readonly promote: boolean;
    readonly demote: boolean;
  };
  readonly hardBreak?: boolean;
  readonly inlineMath?: boolean;
  readonly mathBlock?: boolean;
  readonly formula?: boolean;
  readonly formulaCopy?: boolean;
  readonly alert?: MarkdownAlertKind;
  readonly tableFromText?: boolean;
  readonly table: TableEditAvailability;
  readonly tableAlignment?: TableAlignmentFeedback;
  readonly tableResize?: boolean;
  readonly codeLanguage?: boolean;
  readonly codeBlock?: boolean;
  readonly diagram?: boolean;
  readonly diagramImage?: boolean;
  readonly image?: boolean;
  readonly autoIndentCode?: boolean;
  readonly codeIndentation?: { readonly outdent?: boolean };
  readonly taskStatus?: {
    readonly complete: boolean;
    readonly incomplete: boolean;
  };
  readonly list?: { readonly indent: boolean; readonly outdent: boolean };
  readonly listItems?: { readonly up: boolean; readonly down: boolean };
  readonly active: Readonly<
    Partial<Record<MarkdownFormatCommand, FormatActivity>>
  >;
}

const inlineNodes = {
  bold: "StrongEmphasis",
  italic: "Emphasis",
  strikethrough: "Strikethrough",
  underline: "Underline",
  superscript: "SuperscriptTag",
  subscript: "SubscriptTag",
  highlight: "Highlight",
  inlineCode: "InlineCode",
  link: "Link",
} as const;

/** Derive toolbar feedback from canonical Markdown, never from rendered HTML.
 * Work is bounded even when the whole of a very large document is selected. */
function formattingFeedback(
  state: EditorState,
  tree: ReturnType<typeof syntaxTreeAt>,
  table: Pick<MarkdownFormattingContext, "table" | "tableAlignment">,
): MarkdownFormattingContext {
  const active: Partial<Record<MarkdownFormatCommand, FormatActivity>> = {};
  const notes = state.selection.ranges.map((range) =>
    range.to - range.from > 32_768
      ? []
      : footnoteMarkers(state, range.from, range.to, tree),
  );
  for (const [command, name] of Object.entries(inlineNodes)) {
    const values = state.selection.ranges.map((range, id): FormatActivity => {
      if (range.to - range.from > 32_768) return "mixed";
      if (
        notes[id]!.some((marker) =>
          range.empty
            ? range.head > marker.from && range.head < marker.to
            : range.from >= marker.from && range.to <= marker.to,
        )
      )
        return false;
      const math =
        command in typingStyleBits
          ? protectedMathRanges(state, range.from, range.to, tree).filter(
              (span) =>
                range.empty
                  ? span.from < range.head && span.to > range.head
                  : span.from < range.to && span.to > range.from,
            )
          : [];
      if (range.empty && command in typingStyleBits) {
        if (math.length) return false;
        return Boolean(
          caretStyleFlags(state, range.head, tree) &
          typingStyleBits[command as keyof typeof typingStyleBits],
        );
      }
      let node = tree.resolve(range.from, 1);
      while (true) {
        if (
          node.name === name &&
          range.to <= node.to &&
          !math.length &&
          !(command === "link" && startsWithFootnoteReference(state, node))
        )
          return true;
        if (!node.parent) break;
        node = node.parent;
      }
      if (range.empty) return false;
      const styled = new Uint8Array(range.to - range.from);
      const omitted = new Uint8Array(styled.length);
      tree.iterate({
        from: range.from,
        to: range.to,
        enter(node) {
          const from = Math.max(0, node.from - range.from);
          const to = Math.min(styled.length, node.to - range.from);
          if (
            node.name === name &&
            !(
              command === "link" &&
              startsWithFootnoteReference(state, node.node)
            )
          )
            styled.fill(1, from, to);
          if (node.name === "Table") omitted.fill(1, from, to);
          if (node.name === "TableCell") omitted.fill(0, from, to);
          if (
            [
              "FencedCode",
              "CodeBlock",
              "LinkReference",
              "Image",
              "HorizontalRule",
            ].includes(node.name)
          ) {
            omitted.fill(1, from, to);
            return false;
          }
          if (/(?:Mark|URL|LinkTitle)$/u.test(node.name))
            omitted.fill(1, from, to);
        },
      });
      const text = state.doc.sliceString(range.from, range.to);
      for (const marker of notes[id]!)
        omitted.fill(
          1,
          Math.max(0, marker.from - range.from),
          Math.min(omitted.length, marker.to - range.from),
        );
      for (const span of math)
        omitted.fill(
          1,
          Math.max(0, span.from - range.from),
          Math.min(omitted.length, span.to - range.from),
        );
      for (const match of text.matchAll(/<!---->/gu))
        if (isInlineStyleBoundary(state, range.from + match.index, tree))
          omitted.fill(1, match.index, match.index + match[0].length);
      let active = 0;
      let plain = 0;
      for (let index = 0; index < text.length; index++) {
        if (omitted[index] || /\s/u.test(text[index]!)) continue;
        if (styled[index]) active++;
        else plain++;
      }
      return active > 0 ? (plain > 0 ? "mixed" : true) : false;
    });
    active[command as MarkdownFormatCommand] = values.every(
      (value) => value === values[0],
    )
      ? values[0]
      : "mixed";
  }
  const headings: number[] = [];
  const blocks: Record<string, boolean[]> = {
    blockquote: [],
    bulletList: [],
    orderedList: [],
    taskList: [],
    codeBlock: [],
  };
  let count = 0;
  for (const range of state.selection.ranges) {
    const start = state.doc.lineAt(range.from);
    const end = state.doc.lineAt(
      range.to > range.from && range.to === state.doc.lineAt(range.to).from
        ? range.to - 1
        : range.to,
    );
    for (let number = start.number; number <= end.number; number++) {
      if (++count > 512)
        return {
          heading: "mixed",
          ...table,
          active: {
            ...active,
            blockquote: "mixed",
            bulletList: "mixed",
            orderedList: "mixed",
            taskList: "mixed",
            codeBlock: "mixed",
          },
        };
      const line = state.doc.line(number);
      if (line.text.trim() === "" && start.number !== end.number) continue;
      let point = Math.min(
        line.to,
        range.empty
          ? range.head
          : Math.max(
              range.from,
              line.from + Math.max(0, line.text.search(/\S/u)),
            ),
      );
      let node = tree.resolve(
        point,
        point === line.to && point > line.from ? -1 : 1,
      );
      // Resolve past only the leading parsed container marks. Iterating the
      // whole physical line would also walk all inline text in a huge paragraph.
      while (
        ["QuoteMark", "ListMark"].includes(node.name) &&
        node.to < line.to
      ) {
        point = node.to;
        while (
          point < line.to &&
          /[ \t]/u.test(state.doc.sliceString(point, point + 1))
        )
          point++;
        node = tree.resolve(point, point === line.to ? -1 : 1);
      }
      let code = false;
      let quote = false;
      let heading = 0;
      let item: typeof node | null = null;
      while (true) {
        if (["FencedCode", "CodeBlock"].includes(node.name)) code = true;
        if (node.name === "Blockquote") quote = true;
        const title = /^(?:ATXHeading|SetextHeading)([1-6])$/u.exec(node.name);
        if (title) heading = Number(title[1]);
        if (node.name === "ListItem" && !item) item = node;
        if (!node.parent) break;
        node = node.parent;
      }
      headings.push(code ? 0 : heading);
      const task =
        !code && Boolean(item?.getChild("Task")?.getChild("TaskMarker"));
      blocks.codeBlock!.push(code);
      blocks.blockquote!.push(quote);
      blocks.taskList!.push(task);
      blocks.bulletList!.push(
        !code && !task && item?.parent?.name === "BulletList",
      );
      blocks.orderedList!.push(
        !code && !task && item?.parent?.name === "OrderedList",
      );
    }
  }
  for (const [command, values] of Object.entries(blocks))
    active[command as MarkdownFormatCommand] =
      values.length > 0 && values.every(Boolean)
        ? true
        : values.some(Boolean)
          ? "mixed"
          : false;
  const heading = headings.every((value) => value === headings[0])
    ? (headings[0] ?? 0)
    : "mixed";
  active.paragraph = heading === "mixed" ? "mixed" : heading === 0;
  for (let level = 1; level <= 6; level++)
    active[`heading${level}` as MarkdownFormatCommand] =
      heading === "mixed" ? "mixed" : heading === level;
  return {
    heading,
    active,
    ...table,
  };
}

/** Finish the existing availability work before reading its resulting tree. */
export function getMarkdownFormattingContext(
  state: EditorState,
  tableOwner?: TableCellOwner & {
    readonly idle?: boolean;
    readonly selecting?: boolean;
  },
): MarkdownFormattingContext {
  let lines = 0;
  for (const range of state.selection.ranges) {
    const end =
      range.to > range.from && range.to === state.doc.lineAt(range.to).from
        ? range.to - 1
        : range.to;
    lines +=
      state.doc.lineAt(end).number - state.doc.lineAt(range.from).number + 1;
    // Keep the original large-selection fast path: these reads must not start
    // the availability parsers when feedback is deliberately capped at 512 lines.
    if (lines > 512) {
      const tableFeedback = getTableFormattingFeedback(state, tableOwner);
      const feedback = formattingFeedback(
        state,
        syntaxTreeAt(state, state.selection.ranges.at(-1)!.to),
        tableFeedback,
      );
      const codeIndentation = tableOwner
        ? undefined
        : getManualCodeIndentationAvailability(state);
      if (!codeIndentation) return feedback;
      const code = codeBlockAt(state, state.selection.main.head);
      const { from, to } = state.selection.main;
      return {
        ...feedback,
        active: { ...feedback.active, codeBlock: true },
        codeBlock: true,
        codeIndentation,
        codeLanguage: canEditCodeFenceInfo(state),
        autoIndentCode:
          code !== null &&
          from >= code.from &&
          to <= code.to &&
          canAutoIndentCode(state, code),
      };
    }
  }
  const taskStatus = getTaskStatusAvailability(state);
  const list = getListIndentAvailability(state);
  const hardBreak = canInsertHardBreak(state);
  const tableFeedback = getTableFormattingFeedback(state, tableOwner);
  const tableResize = canResizeTable(state);
  const tree = syntaxTreeAt(state, state.selection.ranges.at(-1)!.to);
  const codeBlock = tableOwner
    ? null
    : codeBlockAt(state, state.selection.main.head);
  const feedback = formattingFeedback(state, tree, tableFeedback);
  const active = feedback.active;
  const inMathBlock = !tableOwner && mathBlockAtSelection(state, tree) !== null;
  const formulaCopy =
    !tableOwner?.idle &&
    !tableOwner?.selecting &&
    canReadFormula(state, tree, inMathBlock);
  const diagramImage =
    codeBlock?.fenced === true && canReadDiagram(state, tree);
  return {
    ...feedback,
    headingAdjustment: getHeadingLevelAvailability(state),
    tableResize,
    codeLanguage: canEditCodeFenceInfo(state),
    codeBlock: codeBlock !== null,
    diagram: !state.readOnly && diagramImage,
    diagramImage,
    image: hasImageAtSelection(state, tree),
    alert:
      !state.readOnly && !tableOwner
        ? alertAtSelection(state, tree)?.current
        : undefined,
    mathBlock: !state.readOnly && inMathBlock,
    formula: !state.readOnly && formulaCopy,
    formulaCopy,
    autoIndentCode: canAutoIndentCode(state, codeBlock),
    codeIndentation: tableOwner
      ? undefined
      : getManualCodeIndentationAvailability(state),
    taskStatus,
    list,
    listItems:
      !state.readOnly &&
      !tableOwner &&
      (active.bulletList || active.orderedList || active.taskList)
        ? listItemActionsAtSelection(state, tree)
        : undefined,
    hardBreak,
    inlineMath:
      !tableOwner?.idle &&
      !tableOwner?.selecting &&
      canFormatInlineMath(state, tree),
    tableFromText: !tableOwner && canConvertSelectionToTable(state, tree),
  };
}
