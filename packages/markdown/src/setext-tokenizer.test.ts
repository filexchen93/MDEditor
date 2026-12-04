import assert from "node:assert/strict";
import fs from "node:fs";
import { Marked } from "marked";
import { expect, it } from "vitest";
import { createMarkdownMarkedExtension } from "./extensions.js";
import { tokenizeSetextHeading } from "./setext-tokenizer.js";

const modes = ["gfm", "commonmark", "pedantic"] as const;
const pair = (mode: (typeof modes)[number]) => {
  const options = {
    async: false,
    gfm: mode === "gfm",
    pedantic: mode === "pedantic",
  };
  const reference = new Marked(options);
  const parser = new Marked(options);
  parser.use({ tokenizer: { lheading: tokenizeSetextHeading } });
  return { parser, reference };
};

it.each(modes)("preserves every specification fixture token in %s", (mode) => {
  for (const file of ["commonmark-0.31.2.json", "gfm-0.29.0.gfm.13.json"]) {
    const cases = JSON.parse(
      fs.readFileSync(
        new URL("../../../tests/fixtures/spec/" + file, import.meta.url),
        "utf8",
      ),
    ) as { markdown: string }[];
    const { parser, reference } = pair(mode);
    for (const entry of cases)
      assert.deepEqual(
        parser.lexer(entry.markdown),
        reference.lexer(entry.markdown),
        entry.markdown,
      );
  }
});

it.each(modes)(
  "preserves interruption and newline boundaries in %s",
  (mode) => {
    const lines = [
      "foo",
      " foo",
      "   foo",
      "> quote",
      "- item",
      "1. item",
      "1) item",
      "2. item",
      "    code",
      "\tcode",
      "<x>",
      "<x>\n",
      "|a|b|",
      "|---|---|",
      "# head",
      "#######",
      "***",
      "---",
      "a\u2028b",
      "a\u2029b",
      "中文🙂",
      "a  ",
      "a\t",
      "**bold**",
      "[x](u)",
      "`code`",
      "![]()",
      "---x",
      "==x",
      "a\rb",
      "",
    ];
    const { parser, reference } = pair(mode);
    let checked = 0;
    for (const first of lines)
      for (const second of [
        ...lines,
        "===",
        "---",
        "==",
        "-",
        "  ===  ",
        "====\t",
        "    ---",
      ])
        for (const ending of ["", "\n", "\n---", "\n===\n", "\n\nnext\n"]) {
          const source = first + "\n" + second + ending;
          assert.deepEqual(
            parser.lexer(source),
            reference.lexer(source),
            source,
          );
          checked++;
        }
    expect(checked).toBe(5890);
  },
);

const endings = [
  "\n",
  "\nnext line\n",
  "\n===\n",
  "\n---\n",
  "\n\nnext paragraph\n",
];
for (const mib of [1, 10])
  it.each(endings)(
    `renders the complete ${mib} MiB paragraph with %j`,
    (ending) => {
      const prefix = "中文🙂 " + "a".repeat(mib * 1024 * 1024);
      const source = prefix + ending;
      const parser = new Marked({ async: false, gfm: true });
      parser.use(createMarkdownMarkedExtension(source));
      const html = parser.parse(source);
      if (typeof html !== "string")
        throw new Error("Expected synchronous HTML");
      if (ending === "\n===\n" || ending === "\n---\n") {
        const level = ending.includes("=") ? 1 : 2;
        expect(html.startsWith(`<h${level} `)).toBe(true);
        expect(html.endsWith(">" + prefix + `</h${level}>`)).toBe(true);
      } else {
        const expected =
          ending === "\n\nnext paragraph\n"
            ? `<p>${prefix}</p>\n<p>next paragraph</p>\n`
            : `<p>${prefix}${ending === "\nnext line\n" ? "\nnext line" : ""}</p>\n`;
        expect(html).toBe(expected);
      }
    },
  );

it("renders a heading spanning one hundred thousand soft lines", () => {
  const body = Array<string>(100_000).fill("word").join("\n");
  const source = body + "\n===\n";
  const parser = new Marked({ async: false, gfm: true });
  parser.use({ tokenizer: { lheading: tokenizeSetextHeading } });
  expect(parser.parse(source)).toBe(`<h1>${body}</h1>\n`);
});
