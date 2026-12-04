import type { MarkdownConfig } from "@lezer/markdown";

/** Keep caret labels atomic so ordinary link/image labels cannot resolve them
 * as nested reference links before their outer bracket pair is completed. */
export const footnoteReferenceSyntax: MarkdownConfig = {
  defineNodes: ["FootnoteReference"],
  parseInline: [
    {
      name: "FootnoteReference",
      before: "Link",
      parse(cx, next, from) {
        if (next !== 91 || cx.char(from + 1) !== 94) return -1;
        let to = from + 2;
        while (to < cx.end && cx.char(to) !== 93) {
          if (/\s/u.test(cx.slice(to, to + 1))) return -1;
          to++;
        }
        return to > from + 2 && cx.char(to) === 93
          ? cx.addElement(cx.elt("FootnoteReference", from, to + 1))
          : -1;
      },
    },
  ],
};
