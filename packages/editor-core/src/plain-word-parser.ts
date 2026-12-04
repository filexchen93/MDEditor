import { Autolink, type MarkdownConfig } from "@lezer/markdown";

const autolink = Autolink.parseInline![0]!;

function isAsciiAlphanumeric(code: number): boolean {
  return (
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122)
  );
}

/** Batch ordinary words after the unchanged GFM autolink rule declines them.
 * Reuse its existing dispatch slot, after the other inline opening rules.
 * Non-ASCII characters cannot start GFM autolinks. Punctuation still reaches
 * the original rule; recognized links and all syntax nodes remain unchanged.
 */
export const plainWordRunSyntax = {
  parseInline: [
    {
      name: "Autolink",
      parse(context, next, from) {
        if (next > 127) return -1;
        const result = autolink.parse(context, next, from);
        if (result >= 0 || !isAsciiAlphanumeric(next)) return result;
        let to = from + 1;
        while (to < context.end && isAsciiAlphanumeric(context.char(to))) to++;
        return to;
      },
    },
  ],
} satisfies MarkdownConfig;
