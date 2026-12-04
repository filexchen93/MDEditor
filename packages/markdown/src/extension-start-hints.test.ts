import { Lexer, Marked } from "marked";
import { describe, expect, it, vi } from "vitest";
import { createMarkdownMarkedExtension } from "./extensions.js";
import { createMarkdownProfile } from "./profile.js";

const definitions = [
  {
    name: "mdTableOfContents",
    marker: "[ToC]",
    pattern: /\n {0,3}\[toc\][ \t]*(?:\r?\n|$)/iu,
  },
  {
    name: "mdAlert",
    marker: "> [!NOTE]",
    pattern: /\n {0,3}>[ \t]*\[!(?:NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/iu,
  },
  {
    name: "mdFootnoteDefinition",
    marker: "[^中文]: note",
    pattern: /\n {0,3}\[\^[^\]\s]+\]:/u,
  },
  { name: "mdBlockMath", marker: "$$x+y$$", pattern: /\n {0,3}\$\$/u },
] as const;
function hint(name: string) {
  const profile = createMarkdownProfile({
    tableOfContents: name === "mdTableOfContents",
    alerts: name === "mdAlert",
    footnotes: name === "mdFootnoteDefinition",
    blockMath: name === "mdBlockMath",
  });
  const entry = createMarkdownMarkedExtension("", profile).extensions?.find(
    (entry) => entry.name === name,
  );
  if (!entry || !("start" in entry) || typeof entry.start !== "function")
    throw new Error("Missing hint " + name);
  const lexer = new Lexer();
  return (source: string) => entry.start!.call({ lexer }, source);
}
const reference = (pattern: RegExp, source: string) => {
  const match = pattern.exec(source);
  return match === null ? undefined : match.index + 1;
};

describe("literal candidate extension start hints", () => {
  for (const { name, marker, pattern } of definitions) {
    it.each(["\n", "\r\n"])(
      `${name} keeps exact line boundaries in %j`,
      (eol) => {
        const start = hint(name);
        const sources = [
          marker,
          " " + marker,
          eol + marker,
          eol + "   " + marker,
          eol + "    " + marker,
          eol + "\t" + marker,
          eol + "x" + marker,
          eol + "\\" + marker,
          "中文😀" + eol + "  " + marker + eol,
          eol + "    " + marker + eol + " " + marker,
          marker + eol + marker,
          "head" + eol + marker + " tail" + eol + marker,
          "head" + eol + marker + "\t" + eol + "tail",
          "head" + eol + "[toaster] > [^] $ nope" + eol + marker,
        ];
        for (const source of sources)
          expect(start(source)).toBe(reference(pattern, source));
        for (const source of [...sources].reverse())
          expect(start(source)).toBe(reference(pattern, source));
      },
    );

    it(`${name} keeps suffix, consumed-marker and unrelated nested inputs independent`, () => {
      const start = hint(name);
      const root = "before\n" + marker + "\nlast\n" + marker + "\ntail";
      const nested = [
        "projected\n" + marker,
        "> " + marker,
        "same length?",
        marker + "\n",
        "tail",
        "",
      ];
      for (let offset = 0; offset <= root.length; offset++) {
        const source = root.slice(offset);
        expect(start(source)).toBe(reference(pattern, source));
        for (const value of nested)
          expect(start(value)).toBe(reference(pattern, value));
        expect(start(source)).toBe(reference(pattern, source));
      }
    });

    it(`${name} matches the prior expression for deterministic changing windows`, () => {
      const start = hint(name);
      let seed = 0x37a25;
      const next = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed;
      };
      const pieces = [
        "\n",
        "\r\n",
        " ",
        "    ",
        "\t",
        "中😀",
        marker,
        "[toc]",
        "[^x]:",
        "$$",
        "> [!TIP]",
        "\\",
        "[",
        "]",
        "\r",
        "`",
        "<div>",
        "x",
      ];
      for (let sample = 0; sample < 600; sample++) {
        let source = "";
        for (let index = 0; index < 8 + (next() % 30); index++)
          source += pieces[next() % pieces.length];
        for (const value of [
          source,
          source.slice(next() % (source.length + 1)),
          "prefix\n" + source,
          source,
        ])
          expect(start(value)).toBe(reference(pattern, value));
      }
    });

    it(`${name} avoids repeating known-negative expensive scans of literal suffixes`, () => {
      const start = hint(name),
        source = "ordinary 中文 text\n".repeat(6000);
      const native = Object.getOwnPropertyDescriptor(RegExp.prototype, "exec")!
        .value as (this: RegExp, source: string) => RegExpExecArray | null;
      let scannedCharacters = 0;
      const spy = vi
        .spyOn(RegExp.prototype, "exec")
        .mockImplementation(function (this: RegExp, value: string) {
          if (
            (this.source === pattern.source ||
              this.source === "^" + pattern.source) &&
            this.flags === pattern.flags
          )
            scannedCharacters += value.length;
          return native.call(this, value);
        });
      try {
        for (let index = 0; index < 100; index++)
          expect(start(source.slice(index * 100))).toBeUndefined();
        expect(scannedCharacters).toBeLessThanOrEqual(source.length * 2);
      } finally {
        spy.mockRestore();
      }
    });
  }

  it("profile-disabled hints remain absent", () => {
    const extension = createMarkdownMarkedExtension(
      "",
      createMarkdownProfile({
        tableOfContents: false,
        alerts: false,
        footnotes: false,
        blockMath: false,
      }),
    );
    expect(
      extension.extensions?.filter((entry) =>
        definitions.some((definition) => definition.name === entry.name),
      ),
    ).toEqual([]);
  });

  const documents = [
    "# 中文\n\nordinary\n[TOC]\n\n## 后文\n",
    "before\n\n> [!NOTE]\n> quote\n>\n> [TOC]\n\n## heading\n",
    "before\n\n- item\n\n  [^id]: note **bold**\n\ntext[^id]\n",
    "before\n\n> - [x] $$\n>   x + y\n>   $$\n\nkept\n",
    "```md\n[TOC]\n[^literal]: no\n$$\nx\n$$\n```\n\n# real\n",
    "<div>\n[TOC]\n[^html]: raw\n</div>\n\nafter\n",
    "first\n\n    [TOC]\n    [^code]: literal\n\n[TOC]\n\n# real\n",
    "body[^id]\n\n[^id]: first\n\n    nested paragraph\n\n[TOC]\n\n# heading\n",
  ];
  it.each(documents)("keeps complete Marked output for %j", (source) => {
    function render(legacy: boolean, text: string) {
      const extension = createMarkdownMarkedExtension(text);
      if (legacy)
        for (const entry of extension.extensions ?? []) {
          const definition = definitions.find(
            (definition) => definition.name === entry.name,
          );
          if (definition && "start" in entry)
            entry.start = (value) => reference(definition.pattern, value);
        }
      const parser = new Marked({ async: false, gfm: true });
      parser.use(extension);
      return parser.parse(text);
    }
    for (const text of [source, source.replaceAll("\n", "\r\n")])
      expect(render(false, text)).toBe(render(true, text));
  });
});
