import { Lexer, Marked } from "marked";
import { describe, expect, it, vi } from "vitest";
import { createMarkdownMarkedExtension } from "./extensions.js";
import { createMarkdownProfile } from "./profile.js";

const definitions = [
  {
    name: "mdTableOfContents",
    flag: "tableOfContents",
    pattern: /\n {0,3}\[toc\][ \t]*(?:\r?\n|$)/iu,
  },
  {
    name: "mdAlert",
    flag: "alerts",
    pattern: /\n {0,3}>[ \t]*\[!(?:NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/iu,
  },
  {
    name: "mdFootnoteDefinition",
    flag: "footnotes",
    pattern: /\n {0,3}\[\^[^\]\s]+\]:/u,
  },
  { name: "mdBlockMath", flag: "blockMath", pattern: /\n {0,3}\$\$/u },
] as const;
const documents = [
  "中文🙂\n\n[TOC]\n\n## heading\n\n> [!NOTE]\n> alert\n\n$$x+y$$\n\nbody[^a]\n\n[^a]: note\n",
  "> - [x] [TOC]\n>\n> > [!TIP]\n> > nested\n\n- item\n\n  [^a]: nested **note**\n",
  "```md\n[TOC]\n> [!NOTE]\n[^a]: literal\n$$\nx\n$$\n```\n\n<div>\n[TOC]\n[^html]: raw\n</div>\n\nkept\n",
  "inline [TOC] > [!NOTE] [^a]: $$\n    [TOC]\n\t[^a]: literal\n\n   [ToC]\n\n> [!CAUTION]\n> end\n",
];
function profileFor(mask: number) {
  return createMarkdownProfile({
    tableOfContents: Boolean(mask & 1),
    alerts: Boolean(mask & 2),
    footnotes: Boolean(mask & 4),
    blockMath: Boolean(mask & 8),
  });
}
const expectedStart = (source: string, mask: number) => {
  const values = definitions.flatMap((definition, bit) => {
    if (!(mask & (1 << bit))) return [];
    const match = definition.pattern.exec(source);
    return match === null ? [] : [match.index + 1];
  });
  return values.length ? Math.min(...values) : undefined;
};
describe("combined enabled block-start advisory", () => {
  for (let mask = 0; mask < 16; mask++) {
    it(`registers one exact earliest advisory for profile ${mask}`, () => {
      const extension = createMarkdownMarkedExtension("", profileFor(mask));
      const starts =
        extension.extensions?.flatMap((entry) =>
          "start" in entry &&
          typeof entry.start === "function" &&
          definitions.some((definition) => definition.name === entry.name)
            ? [entry.start]
            : [],
        ) ?? [];
      expect(starts).toHaveLength(mask === 0 ? 0 : 1);
      const lexer = new Lexer();
      const values = [
        "",
        ...documents,
        ...documents.map((text) => text.replaceAll("\n", "\r\n")),
      ];
      let seed = 0x37a25;
      const pieces = [
        "\n",
        "\r\n",
        " ",
        "    ",
        "\t",
        "中文🙂",
        "[TOC]",
        "> [!TIP]",
        "[^a]: x",
        "$$x$$",
        "inline > nope",
        "\\[TOC]",
        "[toc] tail",
      ];
      for (let sample = 0; sample < 100; sample++) {
        let value = "";
        for (let part = 0; part < 20; part++) {
          seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
          value += pieces[seed % pieces.length];
        }
        values.push(value, value.slice(seed % (value.length + 1)));
      }
      for (const source of [...values, ...values.slice().reverse()])
        expect(starts[0]?.call({ lexer }, source)).toBe(
          expectedStart(source, mask),
        );
    });

    it(`preserves complete independent-hint Marked output for profile ${mask}`, () => {
      const render = (source: string, independent: boolean) => {
        const extension = createMarkdownMarkedExtension(
          source,
          profileFor(mask),
        );
        if (independent)
          for (const entry of extension.extensions ?? []) {
            const definition = definitions.find(
              (item) => item.name === entry.name,
            );
            if (definition && "start" in entry)
              entry.start = (value) => {
                const match = definition.pattern.exec(value);
                return match === null ? undefined : match.index + 1;
              };
          }
        const parser = new Marked({ async: false, gfm: true });
        parser.use(extension);
        return parser.parse(source);
      };
      for (const document of documents)
        for (const source of [document, document.replaceAll("\n", "\r\n")])
          expect(render(source, false)).toBe(render(source, true));
    });
  }

  it("does not scan the remaining document for absent other markers after a nearby valid boundary", () => {
    const source = "head\n> [!NOTE]\n" + "ordinary 中文🙂\n".repeat(6000),
      extension = createMarkdownMarkedExtension(source),
      lexer = new Lexer();
    const descriptor = Object.getOwnPropertyDescriptor(
        String.prototype,
        "indexOf",
      )!,
      native = descriptor.value as (
        this: string,
        marker: string,
        from?: number,
      ) => number;
    let requestedCharacters = 0;
    const spy = vi
      .spyOn(String.prototype, "indexOf")
      .mockImplementation(function (
        this: string,
        marker: string,
        from?: number,
      ) {
        if (["[t", "[T", "[^"].includes(marker))
          requestedCharacters += Math.max(0, this.length - (from ?? 0));
        return native.call(this, marker, from);
      });
    try {
      const values =
        extension.extensions
          ?.flatMap((entry) =>
            "start" in entry && typeof entry.start === "function"
              ? [entry.start.call({ lexer }, source)]
              : [],
          )
          .filter((value): value is number => typeof value === "number") ?? [];
      expect(Math.min(...values)).toBe(5);
      expect(requestedCharacters).toBeLessThanOrEqual(source.length);
    } finally {
      spy.mockRestore();
    }
  });
});
