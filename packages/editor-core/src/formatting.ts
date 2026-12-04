import {
  EditorSelection,
  type EditorState,
  type ChangeSpec,
  type SelectionRange,
  type TransactionSpec,
} from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { isolateHistory } from "@codemirror/commands";
import {
  allTextStyleBits,
  formatSelectedTextStyle,
  type TextStyle,
} from "./inline-formatting.js";
import {
  canSetTypingStyle,
  caretStyleFlags,
  setTypingStyles,
  restoreSelectionTypingStyles,
  typingStyleBits,
  typingStyleState,
} from "./typing-style.js";
import { getMarkdownFormattingContext } from "./formatting-context.js";
import { decodeImageAttribute } from "@mdeditor/markdown";
import { selectionInputEnabled } from "./selection-input.js";
import { protectedMathRanges } from "./editing-context.js";
import { recordLiteralSelection } from "./selection-history.js";
import { footnoteMarkers } from "./footnote-markers.js";
import { createMarkdownFootnoteNavigation } from "./footnote-navigation.js";
import { createDiagramInsertionTransaction } from "./diagram-insertion.js";
import { insertStandaloneBlock } from "./standalone-block.js";
import { createListIndentTransaction } from "./list-indent.js";
import { prepareManualCodeIndentation } from "./manual-code-indent.js";
import { createTaskStatusTransaction } from "./task-status.js";
import { createHeadingFormattingTransaction } from "./heading-format.js";
import { createInlineMathTransaction } from "./inline-math-format.js";
import { createTableFromTextTransaction } from "./table-from-text.js";
import { codeFenceDefaults, usedCodeFenceLanguage } from "./code-language.js";
import {
  canInsertHardBreak,
  createHardBreakTransaction,
} from "./hard-break.js";
import {
  prepareMarkdownFootnote,
  createMarkdownFootnoteEdit,
} from "./footnote-editing.js";

export type MarkdownFormatCommand =
  | TextStyle
  | "clearStyles"
  | "link"
  | "image"
  | "heading1"
  | "heading2"
  | "heading3"
  | "heading4"
  | "heading5"
  | "heading6"
  | "promoteHeading"
  | "demoteHeading"
  | "paragraph"
  | "blockquote"
  | "bulletList"
  | "orderedList"
  | "taskList"
  | "taskComplete"
  | "taskIncomplete"
  | "indentList"
  | "outdentList"
  | "codeBlock"
  | "inlineMath"
  | "mathBlock"
  | "diagram"
  | "footnote"
  | "footnoteNavigate"
  | "horizontalRule"
  | "toc"
  | "pageBreak"
  | "hardBreak"
  | "table"
  | "tableFromText";

const starterTable = "| 列 1 | 列 2 | 列 3 |\n| --- | --- | --- |\n|  |  |  |";
const starterTableFirstCell = starterTable.lastIndexOf("\n") + 3;

interface InlineFormat {
  readonly open: string;
  readonly close: string;
  readonly placeholder: string;
}

const inlineFormats: Readonly<
  Partial<Record<MarkdownFormatCommand, InlineFormat>>
> = {
  bold: { open: "**", close: "**", placeholder: "粗体文本" },
  italic: { open: "*", close: "*", placeholder: "斜体文本" },
  strikethrough: { open: "~~", close: "~~", placeholder: "删除文本" },
  underline: { open: "<u>", close: "</u>", placeholder: "下划线文本" },
  superscript: { open: "<sup>", close: "</sup>", placeholder: "上标文本" },
  subscript: { open: "<sub>", close: "</sub>", placeholder: "下标文本" },
  highlight: { open: "==", close: "==", placeholder: "高亮文字" },
};

function preserveDirection(
  range: SelectionRange,
  from: number,
  to: number,
): SelectionRange {
  return range.anchor <= range.head
    ? EditorSelection.range(from, to)
    : EditorSelection.range(to, from);
}

function surroundRange(
  state: EditorState,
  range: SelectionRange,
  format: InlineFormat,
) {
  const { from, to } = range;
  const selected = state.doc.sliceString(from, to);
  const { open, close, placeholder } = format;
  const nodeName =
    open === "*"
      ? "Emphasis"
      : open === "**"
        ? "StrongEmphasis"
        : open === "~~"
          ? "Strikethrough"
          : null;
  if (nodeName) {
    let node = syntaxTree(state).resolve(Math.min(to, from + 1), 1);
    for (;;) {
      if (node.name === nodeName && from >= node.from && to <= node.to) {
        const opening = node.firstChild;
        const closing = node.lastChild;
        if (opening && closing && opening !== closing) {
          const whole = from === node.from && to === node.to;
          const before = state.doc.sliceString(
            opening.to,
            Math.max(opening.to, from),
          );
          const after = state.doc.sliceString(
            Math.min(closing.from, to),
            closing.from,
          );
          if (
            whole ||
            (range.empty && from >= opening.to && to <= closing.from) ||
            (from >= opening.to &&
              to <= closing.from &&
              before === after &&
              /^[*_~`]*$/u.test(before))
          ) {
            const changes = [
              { from: opening.from, to: opening.to },
              { from: closing.from, to: closing.to },
            ];
            const mapped = state.changes(changes);
            return {
              changes,
              range: preserveDirection(
                range,
                mapped.mapPos(from, 1),
                mapped.mapPos(to, -1),
              ),
            };
          }
        }
      }
      if (!node.parent) break;
      node = node.parent;
    }
  }

  if (
    nodeName === null &&
    selected.length >= open.length + close.length &&
    selected.startsWith(open) &&
    selected.endsWith(close)
  ) {
    const content = selected.slice(open.length, selected.length - close.length);
    return {
      changes: { from, to, insert: content },
      range: preserveDirection(range, from, from + content.length),
    };
  }

  if (
    nodeName === null &&
    from >= open.length &&
    state.doc.sliceString(from - open.length, from) === open &&
    state.doc.sliceString(to, to + close.length) === close
  ) {
    return {
      changes: [
        { from: from - open.length, to: from },
        { from: to, to: to + close.length },
      ],
      range: preserveDirection(range, from - open.length, to - open.length),
    };
  }

  const content = selected || placeholder;
  const insert = `${open}${content}${close}`;
  return {
    changes: { from, to, insert },
    range: preserveDirection(
      range,
      from + open.length,
      from + open.length + content.length,
    ),
  };
}

function longestBacktickRun(text: string): number {
  let longest = 0;
  for (const match of text.matchAll(/`+/gu)) {
    longest = Math.max(longest, match[0].length);
  }
  return longest;
}

/** Whole-block selections include Markdown's structural marks in source state.
 * Apply text styles to editable content so a heading/list/table keeps its shape. */
function formatInlineSelection(
  state: EditorState,
  range: SelectionRange,
  apply: (range: SelectionRange) => ReturnType<typeof surroundRange>,
) {
  if (range.empty) return apply(range);
  const tree = syntaxTree(state);
  const firstLine = state.doc.lineAt(range.from);
  const lastLine = state.doc.lineAt(
    range.to > range.from && range.to === state.doc.lineAt(range.to).from
      ? range.to - 1
      : range.to,
  );
  const prefix =
    /^[\t ]*(?:>[\t ]?)*(?:(?:#{1,6}|[-+*]|\d+[.)])[\t ]+(?:\[[ xX]\][\t ]+)?)?/u;
  const structural =
    /^(?: {0,3}#{1,6}[\t ]|[\t ]*(?:>|[-+*][\t ]|\d+[.)][\t ]|\|))/u;
  if (firstLine.number === lastLine.number && !structural.test(firstLine.text))
    return apply(range);
  const changes: ChangeSpec[] = [];
  let shift = 0;
  let selectionFrom: number | null = null;
  let selectionTo: number | null = null;
  const add = (from: number, to: number) => {
    from = Math.max(range.from, from);
    to = Math.min(range.to, to);
    if (from >= to || state.sliceDoc(from, to).trim() === "") return;
    // A selection of rendered text may start/end just inside an existing style.
    // Include its complete marks when the full visible span is selected, so a
    // second style nests cleanly instead of crossing the first style's marks.
    let startNode = tree.resolve(from, 1);
    while (startNode.parent) {
      const opening = startNode.firstChild;
      if (
        ["StrongEmphasis", "Emphasis", "Strikethrough", "InlineCode"].includes(
          startNode.name,
        ) &&
        opening &&
        from >= opening.to &&
        to >= startNode.to &&
        /^[*_~`]*$/u.test(state.doc.sliceString(opening.to, from))
      )
        from = startNode.from;
      startNode = startNode.parent;
    }
    let endNode = tree.resolve(to, -1);
    while (endNode.parent) {
      const closing = endNode.lastChild;
      if (
        ["StrongEmphasis", "Emphasis", "Strikethrough", "InlineCode"].includes(
          endNode.name,
        ) &&
        closing &&
        to <= closing.from &&
        from <= endNode.from &&
        /^[*_~`]*$/u.test(state.doc.sliceString(to, closing.from))
      )
        to = endNode.to;
      endNode = endNode.parent;
    }
    const part = apply(EditorSelection.range(from, to));
    const description = state.changes(part.changes);
    description.iterChanges((from, to, _newFrom, _newTo, insert) =>
      changes.push({ from, to, insert }),
    );
    selectionFrom ??= part.range.from + shift;
    selectionTo = part.range.to + shift;
    shift += description.newLength - state.doc.length;
  };
  for (let number = firstLine.number; number <= lastLine.number; number++) {
    const line = state.doc.line(number);
    let node = tree.resolve(line.from, 1);
    let code = false;
    let table = false;
    while (true) {
      code ||= node.name === "FencedCode" || node.name === "CodeBlock";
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
          const content = state.sliceDoc(node.from, node.to);
          const leading = content.length - content.trimStart().length;
          const trailing = content.length - content.trimEnd().length;
          add(node.from + leading, node.to - trailing);
          return false;
        },
      });
    } else {
      add(line.from + (prefix.exec(line.text)?.[0].length ?? 0), line.to);
    }
  }
  if (selectionFrom === null || selectionTo === null)
    return { changes: [], range };
  return {
    changes,
    range: preserveDirection(range, selectionFrom, selectionTo),
  };
}

function formatInlineCode(state: EditorState, range: SelectionRange) {
  if (range.empty) {
    let node = syntaxTree(state).resolve(range.from, 1);
    while (node.parent && node.name !== "InlineCode") node = node.parent;
    const opening = node.firstChild;
    const closing = node.lastChild;
    if (
      node.name === "InlineCode" &&
      opening &&
      closing &&
      opening !== closing
    ) {
      const changes = [
        { from: opening.from, to: opening.to },
        { from: closing.from, to: closing.to },
      ];
      return {
        changes,
        range: EditorSelection.cursor(
          state.changes(changes).mapPos(range.head, 1),
        ),
      };
    }
  }
  const selected = state.doc.sliceString(range.from, range.to);
  const existing = /^(`+)( ?)([^\n]*?)( ?)\1$/u.exec(selected);
  if (existing !== null) {
    const content = existing[3] ?? "";
    return {
      changes: { from: range.from, to: range.to, insert: content },
      range: preserveDirection(range, range.from, range.from + content.length),
    };
  }

  const before = state.doc.sliceString(
    Math.max(0, range.from - 32),
    range.from,
  );
  const after = state.doc.sliceString(
    range.to,
    Math.min(state.doc.length, range.to + 32),
  );
  const opening = /(`+)( ?)$/u.exec(before)?.[0];
  const closing = /^( ?)(`+)/u.exec(after)?.[0];
  if (
    opening !== undefined &&
    closing !== undefined &&
    opening.trim().length === closing.trim().length
  ) {
    return surroundRange(state, range, {
      open: opening,
      close: closing,
      placeholder: selected || "代码",
    });
  }

  const content = selected || "代码";
  const fence = "`".repeat(longestBacktickRun(content) + 1);
  const padding = content.startsWith("`") || content.endsWith("`") ? " " : "";
  return surroundRange(state, range, {
    open: `${fence}${padding}`,
    close: `${padding}${fence}`,
    placeholder: content,
  });
}

function formatLink(state: EditorState, range: SelectionRange) {
  const selected = state.doc.sliceString(range.from, range.to);
  const line = state.doc.lineAt(range.from);
  if (range.to <= line.to) {
    for (const match of line.text.matchAll(/\[([^\]\n]+)\]\(([^)\n]+)\)/gu)) {
      const matchFrom = line.from + (match.index ?? 0);
      const matchTo = matchFrom + match[0].length;
      if (range.from < matchFrom || range.to > matchTo) continue;
      const label = match[1] ?? "";
      return {
        changes: { from: matchFrom, to: matchTo, insert: label },
        range: preserveDirection(range, matchFrom, matchFrom + label.length),
      };
    }
  }

  const label = selected || "链接文本";
  const destination = "https://";
  const insert = `[${label}](${destination})`;
  const selectionFrom = selected
    ? range.from + label.length + 3
    : range.from + 1;
  const selectionTo = selected
    ? selectionFrom + destination.length
    : selectionFrom + label.length;
  return {
    changes: { from: range.from, to: range.to, insert },
    range: preserveDirection(range, selectionFrom, selectionTo),
  };
}

function formatImage(state: EditorState, range: SelectionRange) {
  const selected = state.doc.sliceString(range.from, range.to);
  const line = state.doc.lineAt(range.from);
  if (range.to <= line.to) {
    for (const match of line.text.matchAll(/!\[([^\]\n]*)\]\(([^)\n]+)\)/gu)) {
      const matchFrom = line.from + (match.index ?? 0);
      const matchTo = matchFrom + match[0].length;
      if (range.from < matchFrom || range.to > matchTo) continue;
      const alt = match[1] ?? "";
      return {
        changes: { from: matchFrom, to: matchTo, insert: alt },
        range: preserveDirection(range, matchFrom, matchFrom + alt.length),
      };
    }
  }

  const alt = selected || "图片描述";
  const destination = "图片路径";
  const insert = `![${alt}](${destination})`;
  const selectionFrom = selected ? range.from + alt.length + 4 : range.from + 2;
  const selectionTo = selected
    ? selectionFrom + destination.length
    : selectionFrom + alt.length;
  return {
    changes: { from: range.from, to: range.to, insert },
    range: preserveDirection(range, selectionFrom, selectionTo),
  };
}

function selectedLineBounds(state: EditorState, range: SelectionRange) {
  const fromLine = state.doc.lineAt(range.from);
  const inclusiveTo =
    range.to > range.from && range.to === state.doc.lineAt(range.to).from
      ? range.to - 1
      : range.to;
  const toLine = state.doc.lineAt(inclusiveTo);
  return { from: fromLine.from, to: toLine.to };
}

function splitIndent(line: string): { indent: string; content: string } {
  const indent = /^ {0,3}/u.exec(line)?.[0] ?? "";
  return { indent, content: line.slice(indent.length) };
}

function splitListIndent(line: string): { indent: string; content: string } {
  const indent = /^[\t ]*/u.exec(line)?.[0] ?? "";
  return { indent, content: line.slice(indent.length) };
}

function stripQuote(content: string): string {
  return content.replace(/^>[\t ]?/u, "");
}

function stripListMarker(content: string): string {
  return content.replace(/^(?:[-+*]|\d+[.)])[\t ]+/u, "");
}

function stripTaskListMarker(content: string): string {
  return content.replace(/^(?:[-+*]|\d+[.)])[\t ]+\[[ xX]\][\t ]+/u, "");
}

function transformLines(
  state: EditorState,
  range: SelectionRange,
  command: MarkdownFormatCommand,
) {
  const bounds = selectedLineBounds(state, range);
  const source = state.doc.sliceString(bounds.from, bounds.to);
  const lines = source.split("\n");
  const nonBlank = lines.filter((line) => line.trim().length > 0);
  let transformed: readonly string[];

  if (command === "blockquote") {
    const allActive =
      nonBlank.length > 0 &&
      nonBlank.every((line) => splitIndent(line).content.startsWith(">"));
    transformed = lines.map((line) => {
      if (line.trim().length === 0 && lines.length > 1) return line;
      const { indent, content } = splitIndent(line);
      return allActive
        ? `${indent}${stripQuote(content)}`
        : `${indent}> ${stripQuote(content)}`;
    });
  } else if (command === "taskList") {
    if (nonBlank.length === 0) {
      const insert = "- [ ] ";
      return {
        changes: { from: bounds.from, to: bounds.to, insert },
        range: EditorSelection.cursor(bounds.from + insert.length),
      };
    }
    const activePattern = /^(?:[-+*]|\d+[.)])[\t ]+\[[ xX]\][\t ]+/u;
    const allActive = nonBlank.every((line) =>
      activePattern.test(splitListIndent(line).content),
    );
    transformed = lines.map((line) => {
      if (line.trim().length === 0 && lines.length > 1) return line;
      const { indent, content } = splitListIndent(line);
      if (allActive) return `${indent}${stripTaskListMarker(content)}`;
      if (activePattern.test(content)) return line;
      return `${indent}- [ ] ${stripListMarker(content)}`;
    });
  } else {
    const ordered = command === "orderedList";
    const activePattern = ordered ? /^\d+[.)][\t ]+/u : /^[-+*][\t ]+/u;
    const allActive =
      nonBlank.length > 0 &&
      nonBlank.every(
        (line) =>
          activePattern.test(splitListIndent(line).content) &&
          !/^(?:[-+*]|\d+[.)])[\t ]+\[[ xX]\]/u.test(
            splitListIndent(line).content,
          ),
      );
    const orderedItemsByIndent = new Map<string, number>();
    transformed = lines.map((line) => {
      if (line.trim().length === 0 && lines.length > 1) return line;
      const { indent, content } = splitListIndent(line);
      const plain = stripListMarker(stripTaskListMarker(content));
      const item = (orderedItemsByIndent.get(indent) ?? 0) + 1;
      orderedItemsByIndent.set(indent, item);
      return allActive
        ? `${indent}${plain}`
        : `${indent}${ordered ? `${item}.` : "-"} ${plain}`;
    });
  }

  // Change only prefixes. Keep a caret as a caret and preserve the selected
  // content, including a backwards selection, instead of selecting whole lines.
  let position = bounds.from;
  const changes: { from: number; to: number; insert: string }[] = [];
  lines.forEach((line, index) => {
    const next = transformed[index] ?? line;
    if (line !== next) {
      let suffix = 0;
      while (
        suffix < Math.min(line.length, next.length) &&
        line.at(-suffix - 1) === next.at(-suffix - 1)
      )
        suffix++;
      changes.push({
        from: position,
        to: position + line.length - suffix,
        insert: next.slice(0, next.length - suffix),
      });
    }
    position += line.length + 1;
  });
  const mapped = state.changes(changes);
  return {
    changes,
    range: preserveDirection(
      range,
      mapped.mapPos(range.from, 1),
      mapped.mapPos(range.to, range.empty ? 1 : -1),
    ),
  };
}

function proseLiteralContent(
  state: EditorState,
  from: number,
  to: number,
): string {
  const source = state.doc.sliceString(from, to);
  if (!state.facet(selectionInputEnabled)) return source;
  const tree = ensureSyntaxTree(state, to, 50);
  if (!tree) return source;
  const math = protectedMathRanges(state, from, to, tree);
  const atoms: { from: number; to: number; text: string }[] = [];
  tree.iterate({
    from,
    to,
    enter(part) {
      if (
        [
          "FencedCode",
          "CodeBlock",
          "InlineCode",
          "HTMLBlock",
          "HTMLTag",
          "Image",
          "URL",
          "LinkTitle",
          "LinkReference",
        ].includes(part.name)
      )
        return false;
      if (
        !["Escape", "Entity"].includes(part.name) ||
        part.from < from ||
        part.to > to ||
        math.some((range) => part.from < range.to && part.to > range.from)
      )
        return;
      const raw = state.doc.sliceString(part.from, part.to);
      atoms.push({
        from: part.from,
        to: part.to,
        text:
          part.name === "Escape"
            ? raw.slice(1)
            : (decodeImageAttribute(raw) ?? raw),
      });
      return false;
    },
  });
  let result = "";
  let cursor = from;
  for (const atom of atoms) {
    result += state.doc.sliceString(cursor, atom.from) + atom.text;
    cursor = atom.to;
  }
  return result + state.doc.sliceString(cursor, to);
}

function formatCodeBlock(state: EditorState, range: SelectionRange) {
  const bounds = selectedLineBounds(state, range);
  const selected = state.doc.sliceString(bounds.from, bounds.to);
  const firstLine = state.doc.lineAt(bounds.from);
  const lastLine = state.doc.lineAt(bounds.to);
  if (firstLine.number > 1 && lastLine.number < state.doc.lines) {
    const openingLine = state.doc.line(firstLine.number - 1);
    const closingLine = state.doc.line(lastLine.number + 1);
    const opening = /^(`{3,}|~{3,})[^\n]*$/u.exec(openingLine.text);
    if (opening !== null && closingLine.text === opening[1]) {
      return {
        changes: {
          from: openingLine.from,
          to: closingLine.to,
          insert: selected.replaceAll("\n", state.lineBreak),
        },
        range: preserveDirection(
          range,
          openingLine.from,
          openingLine.from + selected.length,
        ),
      };
    }
  }
  const existing = /^(`{3,}|~{3,})[^\n]*\n([\s\S]*?)\n\1$/u.exec(selected);
  if (existing !== null) {
    const content = existing[2] ?? "";
    return {
      changes: {
        from: bounds.from,
        to: bounds.to,
        insert: content.replaceAll("\n", state.lineBreak),
      },
      range: preserveDirection(
        range,
        bounds.from,
        bounds.from + content.length,
      ),
    };
  }

  const content = proseLiteralContent(state, bounds.from, bounds.to) || "代码";
  const fence = "`".repeat(Math.max(3, longestBacktickRun(content) + 1));
  const { language } = state.facet(codeFenceDefaults);
  const opening = fence + language;
  const serializedContent = content.replaceAll("\n", state.lineBreak);
  const insert = `${opening}${state.lineBreak}${serializedContent}${state.lineBreak}${fence}`;
  return {
    changes: { from: bounds.from, to: bounds.to, insert },
    language,
    range: preserveDirection(
      range,
      bounds.from + opening.length + 1,
      bounds.from + opening.length + 1 + content.length,
    ),
  };
}

function formatMathBlock(state: EditorState, range: SelectionRange) {
  const bounds = selectedLineBounds(state, range);
  const selected = state.doc.sliceString(bounds.from, bounds.to);
  const firstLine = state.doc.lineAt(bounds.from);
  const lastLine = state.doc.lineAt(bounds.to);
  if (firstLine.number > 1 && lastLine.number < state.doc.lines) {
    const openingLine = state.doc.line(firstLine.number - 1);
    const closingLine = state.doc.line(lastLine.number + 1);
    const opening = /^(`{3,}|~{3,})(?:katex|math|latex)[\t ]*$/iu.exec(
      openingLine.text,
    );
    if (opening !== null && closingLine.text === opening[1]) {
      return {
        changes: {
          from: openingLine.from,
          to: closingLine.to,
          insert: selected.replaceAll("\n", state.lineBreak),
        },
        range: preserveDirection(
          range,
          openingLine.from,
          openingLine.from + selected.length,
        ),
      };
    }
  }

  const existing =
    /^(`{3,}|~{3,})(?:katex|math|latex)[^\n]*\n([\s\S]*?)\n\1$/iu.exec(
      selected,
    );
  if (existing !== null) {
    const content = existing[2] ?? "";
    return {
      changes: {
        from: bounds.from,
        to: bounds.to,
        insert: content.replaceAll("\n", state.lineBreak),
      },
      range: preserveDirection(
        range,
        bounds.from,
        bounds.from + content.length,
      ),
    };
  }

  const content =
    proseLiteralContent(state, bounds.from, bounds.to) || "E = mc^2";
  const fence = "`".repeat(Math.max(3, longestBacktickRun(content) + 1));
  const serializedContent = content.replaceAll("\n", state.lineBreak);
  const insert = `${fence}katex${state.lineBreak}${serializedContent}${state.lineBreak}${fence}`;
  return {
    changes: { from: bounds.from, to: bounds.to, insert },
    range: preserveDirection(
      range,
      bounds.from + fence.length + "katex".length + 1,
      bounds.from + fence.length + "katex".length + 1 + content.length,
    ),
  };
}

export interface TableInsertionSize {
  readonly columns: number;
  readonly rows: number;
}

/** Insert after the containing block, preserving selected text and surrounding Markdown. */
export function createTableInsertionTransaction(
  state: EditorState,
  size: TableInsertionSize,
): TransactionSpec | null {
  if (
    state.readOnly ||
    !Number.isInteger(size.columns) ||
    size.columns < 1 ||
    size.columns > 20 ||
    !Number.isInteger(size.rows) ||
    size.rows < 1 ||
    size.rows > 100
  )
    return null;
  const range = state.selection.main;
  let position = range.to;
  const tree =
    ensureSyntaxTree(state, Math.min(state.doc.length, position + 1), 50) ??
    syntaxTree(state);
  let node = tree.resolve(position, range.empty ? 1 : -1);
  if (node.name === "Document") node = tree.resolve(position, -1);
  while (node.parent && node.parent.name !== "Document") node = node.parent;
  if (node.name !== "Document") position = Math.max(position, node.to);
  const header = `| ${Array.from({ length: size.columns }, (_, index) => `列 ${index + 1}`).join(" | ")} |`;
  const separator = `| ${Array(size.columns).fill("---").join(" | ")} |`;
  const body = `| ${Array(size.columns).fill("").join(" | ")} |`;
  const block = [
    header,
    separator,
    ...Array.from({ length: size.rows }, () => body),
  ].join("\n");
  const part = insertStandaloneBlock(
    state,
    EditorSelection.cursor(position),
    block,
    header.length + separator.length + 4,
  );
  return {
    changes: part.changes,
    selection: EditorSelection.create([part.range]),
    scrollIntoView: true,
    userEvent: "input.table.insert",
  };
}

/** Builds one undoable transaction over every selection range. */
export function createMarkdownFormattingTransaction(
  state: EditorState,
  command: MarkdownFormatCommand,
): TransactionSpec {
  if (command === "promoteHeading" || command === "demoteHeading")
    return (
      createHeadingFormattingTransaction(
        state,
        command === "promoteHeading" ? "promote" : "demote",
      ) ?? { selection: state.selection }
    );
  if (command === "paragraph" || /^heading[1-6]$/u.test(command))
    return (
      createHeadingFormattingTransaction(
        state,
        command === "paragraph" ? 0 : Number(command.at(-1)),
      ) ?? { selection: state.selection }
    );
  if (command === "taskComplete" || command === "taskIncomplete")
    return (
      createTaskStatusTransaction(state, command === "taskComplete") ?? {
        selection: state.selection,
      }
    );
  if (command === "hardBreak")
    return createHardBreakTransaction(state) ?? { selection: state.selection };
  if (command === "inlineMath")
    return createInlineMathTransaction(state) ?? { selection: state.selection };
  if (command === "tableFromText")
    return (
      createTableFromTextTransaction(state) ?? { selection: state.selection }
    );
  if (command === "indentList" || command === "outdentList") {
    const direction = command === "indentList" ? "indent" : "outdent";
    return (
      prepareManualCodeIndentation(state, direction, "line") ??
      createListIndentTransaction(state, direction) ?? {
        selection: state.selection,
      }
    );
  }
  if (command === "footnoteNavigate")
    return (
      createMarkdownFootnoteNavigation(state)?.transaction ?? {
        selection: state.selection,
      }
    );
  if (
    command === "link" &&
    state.selection.ranges.some((range) =>
      footnoteMarkers(state, range.from, range.to).some((marker) =>
        range.empty
          ? range.head >= marker.from && range.head <= marker.to
          : range.from < marker.to && range.to > marker.from,
      ),
    )
  )
    return { selection: state.selection };
  if (command === "footnote") {
    const target = prepareMarkdownFootnote(state);
    return target
      ? (createMarkdownFootnoteEdit(
          state,
          target,
          target.content || "脚注内容",
        ) ?? {})
      : {};
  }
  if (command === "diagram")
    return createDiagramInsertionTransaction(state, "flowchart") ?? {};
  const format = inlineFormats[command];
  const clearStyles = command === "clearStyles";
  if (clearStyles && state.readOnly) return { selection: state.selection };
  if (format !== undefined || command === "inlineCode" || clearStyles) {
    const hasCarets = state.selection.ranges.some((range) => range.empty);
    const apply =
      !clearStyles &&
      getMarkdownFormattingContext(state).active[command] !== true;
    const selected = formatSelectedTextStyle(
      state,
      command as TextStyle | "clearStyles",
      hasCarets || clearStyles ? apply : undefined,
    );
    if (selected) {
      const intents = hasCarets
        ? state
            .update({ ...selected, filter: false })
            .state.selection.ranges.map((range, index) => {
              const original = state.selection.ranges[index]!;
              const position = original.empty ? original.head : original.from;
              const flags = caretStyleFlags(
                state,
                position,
                clearStyles
                  ? (ensureSyntaxTree(state, position, 50) ?? syntaxTree(state))
                  : syntaxTree(state),
              );
              const allowCode =
                clearStyles ||
                command === "inlineCode" ||
                state.field(typingStyleState, false)?.intents[index]?.allowCode;
              const allowed = canSetTypingStyle(state, position, allowCode);
              const bit = clearStyles
                ? allTextStyleBits
                : typingStyleBits[command as TextStyle];
              const existingIntent = state.field(typingStyleState, false)
                ?.intents[index];
              return {
                at: range.head,
                flags: allowed ? (apply ? flags | bit : flags & ~bit) : flags,
                skip:
                  !allowed ||
                  (clearStyles &&
                    flags === 0 &&
                    (!existingIntent || existingIntent.skip)),
                allowCode,
              };
            })
        : null;
      const effect =
        intents === null
          ? null
          : clearStyles && !state.changes(selected.changes ?? []).empty
            ? restoreSelectionTypingStyles.of({
                styles: intents,
                previous: state.selection.ranges.map((range, index) => {
                  const previous = state.field(typingStyleState, false)
                    ?.intents[index];
                  return {
                    flags: previous?.flags ?? 0,
                    skip: previous?.skip ?? true,
                    allowCode: previous?.allowCode,
                  };
                }),
                allowSelections: true,
              })
            : setTypingStyles.of(intents);
      return {
        ...selected,
        effects: [
          ...(effect ? [effect] : []),
          ...(clearStyles && !state.changes(selected.changes ?? []).empty
            ? [recordLiteralSelection.of()]
            : []),
        ],
        annotations: isolateHistory.of("full"),
        scrollIntoView: true,
        userEvent: `input.format.${command}`,
      };
    }
  }
  let addedLanguage = "";
  const transaction = state.changeByRange((range) => {
    if (format !== undefined)
      return formatInlineSelection(state, range, (part) =>
        surroundRange(state, part, format),
      );
    if (command === "inlineCode")
      return formatInlineSelection(state, range, (part) =>
        formatInlineCode(state, part),
      );
    if (command === "link") return formatLink(state, range);
    if (command === "image") return formatImage(state, range);
    if (command === "codeBlock") {
      const formatted = formatCodeBlock(state, range);
      if (formatted.language) addedLanguage = formatted.language;
      return formatted;
    }
    if (command === "mathBlock") return formatMathBlock(state, range);
    if (command === "horizontalRule") {
      return insertStandaloneBlock(state, range, "---", 3);
    }
    if (command === "toc") {
      return insertStandaloneBlock(state, range, "[toc]", 5);
    }
    if (command === "pageBreak") {
      return insertStandaloneBlock(
        state,
        range,
        '<div class="page-break"></div>',
        30,
      );
    }
    if (command === "table") {
      return insertStandaloneBlock(
        state,
        range,
        starterTable,
        starterTableFirstCell,
      );
    }
    return transformLines(state, range, command);
  });

  return {
    ...transaction,
    annotations: addedLanguage
      ? [isolateHistory.of("full"), usedCodeFenceLanguage.of(addedLanguage)]
      : isolateHistory.of("full"),
    scrollIntoView: true,
    userEvent: `input.format.${command}`,
  };
}

export function runMarkdownFormat(command: MarkdownFormatCommand) {
  return (view: EditorView): boolean => {
    const typing = view.state.field(typingStyleState, false);
    if (
      (view.state.readOnly && command !== "footnoteNavigate") ||
      view.composing ||
      typing?.composing ||
      (typing?.ending &&
        (command === "indentList" || command === "outdentList"))
    )
      return false;
    if (command === "hardBreak" && !canInsertHardBreak(view.state))
      return false;
    const transaction =
      command === "inlineMath"
        ? createInlineMathTransaction(view.state)
        : command === "tableFromText"
          ? createTableFromTextTransaction(view.state)
          : createMarkdownFormattingTransaction(view.state, command);
    if (!transaction) return false;
    view.dispatch(transaction);
    view.focus();
    return true;
  };
}
