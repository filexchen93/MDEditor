import { highlightEnd, readDelimitedScript } from "@mdeditor/markdown";
import type { MarkdownConfig } from "@lezer/markdown";

const htmlStyles = {
  u: { resolve: "Underline", mark: "UnderlineMark" },
  sup: { resolve: "SuperscriptTag", mark: "SuperscriptTagMark" },
  sub: { resolve: "SubscriptTag", mark: "SubscriptTagMark" },
};

/** Keep the standard HTML representation while making balanced bare tags an
 * inline style in the editor tree. Delimiter resolution preserves nested
 * Markdown and skips code/escaped text without scanning ahead for a close. */
export const htmlTextStyleSyntax = {
  defineNodes: Object.values(htmlStyles).flatMap(({ resolve, mark }) => [
    resolve,
    mark,
  ]),
  parseInline: [
    {
      name: "HtmlTextStyle",
      before: "HTMLTag",
      parse(context, next, from) {
        if (next !== 60) return -1;
        const match = /^<(\/?)(u|sup|sub)>/u.exec(
          context.slice(from, from + 6).toLowerCase(),
        );
        if (!match) return -1;
        const tag = match[2] as keyof typeof htmlStyles;
        const closing = match[1] === "/";
        return context.addDelimiter(
          htmlStyles[tag],
          from,
          from + match[0].length,
          !closing,
          closing,
        );
      },
    },
  ],
} satisfies MarkdownConfig;

export const scriptDelimiterSyntax = {
  parseInline: [
    {
      name: "DelimitedScript",
      before: "Escape",
      parse(context, next, from) {
        if (next !== 94 && next !== 126) return -1;
        const span = readDelimitedScript(context.text, from - context.offset);
        if (!span) return -1;
        const { resolve, mark } = next === 94 ? htmlStyles.sup : htmlStyles.sub;
        const to = span.to + context.offset;
        return context.addElement(
          context.elt(resolve, from, to, [
            context.elt(mark, from, from + 1),
            ...span.escapes.map((offset) =>
              context.elt(
                "Escape",
                offset + context.offset,
                offset + context.offset + 2,
              ),
            ),
            context.elt(mark, to - 1, to),
          ]),
        );
      },
    },
  ],
} satisfies MarkdownConfig;

export const highlightSyntax = {
  defineNodes: ["Highlight", "HighlightMark"],
  parseInline: [
    {
      name: "Highlight",
      before: "Escape",
      parse(context, next, from) {
        if (next !== 61) return -1;
        const end = highlightEnd(context.text, from - context.offset);
        if (end < 0) return -1;
        const to = context.offset + end;
        return context.addElement(
          context.elt("Highlight", from, to, [
            context.elt("HighlightMark", from, from + 2),
            ...context.parser.parseInline(
              context.slice(from + 2, to - 2),
              from + 2,
            ),
            context.elt("HighlightMark", to - 2, to),
          ]),
        );
      },
    },
  ],
} satisfies MarkdownConfig;
