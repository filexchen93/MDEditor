import { Language, LanguageSupport } from "@codemirror/language";
import { TreeFragment } from "@lezer/common";
import { tags } from "@lezer/highlight";
import type { MarkdownConfig, MarkdownParser } from "@lezer/markdown";
import { findDocumentInformationHeader } from "@mdeditor/markdown";

type Header = ReturnType<typeof findDocumentInformationHeader>;
let activeHeader: Header = null;

/** A root YAML header is opaque to Markdown fences, headings and lists. */
export const documentInformationSyntax: MarkdownConfig = {
  defineNodes: [{ name: "FrontMatter", block: true, style: tags.meta }],
  parseBlock: [
    {
      name: "FrontMatter",
      before: "HorizontalRule",
      parse(context, line) {
        const header = activeHeader;
        if (
          !header ||
          context.lineStart !== 0 ||
          context.parentType().name !== "Document"
        )
          return false;
        while (context.lineStart < header.bodyTo) {
          if (!context.nextLine()) return false;
        }
        const to = context.lineStart + line.text.length;
        context.nextLine();
        context.addElement(context.elt("FrontMatter", 0, to));
        return true;
      },
    },
  ],
};

export function withDocumentInformationSyntax(
  support: LanguageSupport,
  enabled: boolean,
): LanguageSupport {
  if (!enabled) return support;
  const base = support.language.parser as MarkdownParser;
  // Retain the exact configured code languages, math and footnote parsers when
  // completing an earlier unclosed header invalidates its previous Markdown AST.
  const reparsing = base.configure(documentInformationSyntax);
  const parser = base.configure({
    ...documentInformationSyntax,
    wrap(inner, input, fragments, ranges) {
      // Valid editable metadata is bounded to 64K; never copy a long body on input.
      const candidate =
        ranges[0]?.from === 0 &&
        /^\uFEFF?---(?:[ \t\r\n]|$)/u.test(
          input.read(0, Math.min(input.length, 5)),
        );
      const prefix = candidate
        ? input.read(0, Math.min(input.length, 65536 + 1))
        : "";
      const found = candidate ? findDocumentInformationHeader(prefix) : null;
      const header =
        found &&
        !(
          found.to === prefix.length &&
          input.length > prefix.length &&
          !prefix.endsWith("\n")
        )
          ? found
          : null;
      const parse =
        header && fragments.length
          ? reparsing.createParse(
              input,
              TreeFragment.applyChanges(
                fragments,
                [{ fromA: 0, toA: header.to, fromB: 0, toB: header.to }],
                0,
              ),
              ranges,
            )
          : inner;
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
          const previous = activeHeader;
          activeHeader = header;
          try {
            return parse.advance();
          } finally {
            activeHeader = previous;
          }
        },
      };
    },
  });
  return new LanguageSupport(
    new Language(support.language.data, parser, [], support.language.name),
    support.support,
  );
}
