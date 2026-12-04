import type {
  Element,
  BlockContext,
  Line,
  MarkdownConfig,
  MarkdownParser,
} from "@lezer/markdown";
import { TreeFragment } from "@lezer/common";
import { tags } from "@lezer/highlight";

type ParseInput = Parameters<NonNullable<MarkdownConfig["wrap"]>>[1];
let activeInput: { input: ParseInput; to: number } | null = null;
const limit = 32768;

/** Match only the opening block's outer containers, leaving body syntax raw. */
function continuation(cx: BlockContext, line: Line) {
  const prefix = line.text
    .slice(0, line.basePos)
    .replace(/(?:[-+*]|\d{1,9}[.)])(?=[ \t])/gu, (mark) =>
      " ".repeat(mark.length),
    );
  const parts = prefix.split(">");
  const lists = [false];
  for (let depth = 1; depth < cx.depth; depth++) {
    if (cx.parentType(depth).name === "Blockquote") lists.push(false);
    if (cx.parentType(depth).name === "ListItem")
      lists[lists.length - 1] = true;
  }
  let column = 0,
    offset = 0;
  const widths = parts.map((part, index) => {
    let start = 0;
    if (index > 0) {
      const quote = offset - 1;
      column++;
      const continued = line.markers.some(
        (mark) => mark.from === cx.lineStart + quote,
      );
      if (part[0] === " " || (continued && part[0] === "\t")) {
        column += part[0] === "\t" ? 4 - (column % 4) : 1;
        start = 1;
      }
    }
    const base = column;
    for (const ch of part.slice(start))
      column += ch === "\t" ? 4 - (column % 4) : 1;
    offset += part.length + 1;
    return lists[index] ? column - base : 0;
  });
  return (text: string): string | null => {
    let at = 0,
      column = 0;
    for (let index = 0; index < widths.length; index++) {
      const target = column + widths[index]!;
      while (column < target && /[ \t]/u.test(text[at] ?? "")) {
        column += text[at++] === "\t" ? 4 - (column % 4) : 1;
      }
      if (column < target) {
        // A blank continuation may omit list indentation, but not quote marks.
        return index === widths.length - 1 && /^[ \t]*$/u.test(text.slice(at))
          ? ""
          : null;
      }
      if (index < widths.length - 1) {
        while (/[ \t]/u.test(text[at] ?? ""))
          column += text[at++] === "\t" ? 4 - (column % 4) : 1;
        if (text[at++] !== ">") return null;
        column++;
        if (/[ \t]/u.test(text[at] ?? ""))
          column += text[at++] === "\t" ? 4 - (column % 4) : 1;
      }
    }
    return text.slice(at);
  };
}

/** Complete dollar fences stay a single Paragraph/Task, including blank lines. */
const mathSyntax: MarkdownConfig = {
  defineNodes: [
    { name: "MathMark", style: tags.processingInstruction },
    { name: "MathText", style: tags.content },
  ],
  parseBlock: [
    {
      name: "DollarMath",
      before: "ATXHeading",
      endLeaf(_cx, line) {
        return (
          line.indent - line.baseIndent < 4 &&
          /^\$\$[ \t]*$/u.test(line.text.slice(line.pos))
        );
      },
      parse(cx, line) {
        const input = activeInput?.input;
        if (!input || line.indent - line.baseIndent >= 4) return false;
        const task =
          cx.parentType().name === "ListItem" &&
          /^\[[ xX]\][ \t]+/u.exec(line.text.slice(line.pos));
        const marker = line.pos + (task ? task[0].length : 0);
        if (!/^\$\$[ \t]*$/u.test(line.text.slice(marker))) return false;
        const project = continuation(cx, line);
        const start = cx.lineStart + line.pos;
        const afterOpening = cx.lineStart + line.text.length + 1;
        const end = Math.min(activeInput!.to, start + limit);
        if (afterOpening > end) return false;
        const source = input.lineChunks ? null : input.read(afterOpening, end);
        let closing = -1;
        let offset = afterOpening;
        while (offset < end) {
          const remaining =
            source === null
              ? input.chunk(offset)
              : source.slice(offset - afterOpening);
          const newline = remaining.indexOf("\n");
          const raw = remaining.slice(
            0,
            Math.min(newline < 0 ? remaining.length : newline, end - offset),
          );
          const body = project(raw);
          if (body === null) return false;
          if (/^ {0,3}\$\$[ \t]*$/u.test(body)) {
            // A truncated last line must not be mistaken for a closing fence.
            if (offset + raw.length === end && end < activeInput!.to)
              return false;
            closing = offset;
            break;
          }
          offset += raw.length + 1;
        }
        if (closing < 0) return false;
        const children: Element[] = [];
        if (task) children.push(cx.elt("TaskMarker", start, start + 3));
        children.push(
          cx.elt("MathMark", cx.lineStart + marker, cx.lineStart + marker + 2),
        );
        while (cx.nextLine()) {
          children.push(...line.markers);
          if (cx.lineStart === closing) {
            children.push(
              cx.elt(
                "MathMark",
                cx.lineStart + line.pos,
                cx.lineStart + line.pos + 2,
              ),
            );
            const to = cx.lineStart + line.text.length;
            cx.nextLine();
            cx.addElement(
              cx.elt(task ? "Task" : "Paragraph", start, to, children),
            );
            return true;
          }
          if (line.basePos < line.text.length)
            children.push(
              cx.elt(
                "MathText",
                cx.lineStart + line.basePos,
                cx.lineStart + line.text.length,
              ),
            );
        }
        return false;
      },
    },
  ],
};

/** A changed closing line may complete an opener in an older reused paragraph. */
export function createBlockMathParser(base: MarkdownParser): MarkdownConfig {
  const reparsing = base.configure(mathSyntax);
  return {
    ...mathSyntax,
    wrap(inner, input, fragments, ranges) {
      const invalidations: {
        fromA: number;
        toA: number;
        fromB: number;
        toB: number;
      }[] = [];
      for (const fragment of fragments) {
        if (!fragment.openEnd) continue;
        const start = Math.max(fragment.from, fragment.to - limit);
        const source = input.read(start, fragment.to);
        const candidate = /^[^\n]*\$\$[ \t]*$/mu.exec(source);
        if (!candidate) continue;
        const from = start + candidate.index;
        invalidations.push({
          fromA: from,
          toA: fragment.to,
          fromB: from,
          toB: fragment.to,
        });
      }
      const parse = invalidations.length
        ? reparsing.createParse(
            input,
            TreeFragment.applyChanges(fragments, invalidations, 0),
            ranges,
          )
        : inner;
      // Bind input only during synchronous advance; the base may already have
      // a mixed-language wrapper. Nested/interleaved parses restore the binding.
      return {
        get parsedPos() {
          return parse.parsedPos;
        },
        get stoppedAt() {
          return parse.stoppedAt;
        },
        stopAt(position) {
          parse.stopAt(position);
        },
        advance() {
          const previous = activeInput;
          activeInput =
            ranges.length === 1 ? { input, to: ranges[0]!.to } : null;
          try {
            return parse.advance();
          } finally {
            activeInput = previous;
          }
        },
      };
    },
  };
}
