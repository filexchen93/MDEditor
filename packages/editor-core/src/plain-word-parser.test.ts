import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { language } from "@codemirror/language";
import { TreeFragment, type Tree } from "@lezer/common";
import { Autolink, type MarkdownParser } from "@lezer/markdown";
import { describe, expect, it } from "vitest";
import { createSourceEditorState } from "./source-editor.js";
import { plainWordRunSyntax } from "./plain-word-parser.js";
import { defaultMarkdownProfile } from "@mdeditor/markdown";

const parser = createSourceEditorState({ text: "", mode: "source" }).facet(
  language,
)!.parser as MarkdownParser;
const reference = parser.configure(Autolink);
function nodes(tree: Tree) {
  const cursor = tree.cursor();
  const result: (string | number)[][] = [];
  do {
    result.push([cursor.name, cursor.from, cursor.to]);
  } while (cursor.next());
  return result;
}
function same(source: string, current = parser, original = reference) {
  expect(nodes(current.parse(source)), source).toEqual(
    nodes(original.parse(source)),
  );
}

describe("ordinary word continuations preserve Markdown syntax", () => {
  it.each(["commonmark-0.31.2.json", "gfm-0.29.0.gfm.13.json"])(
    "preserves every node and offset in %s",
    (file) => {
      const cases = JSON.parse(
        fs.readFileSync(
          fileURLToPath(
            new URL("../../../tests/fixtures/spec/" + file, import.meta.url),
          ),
          "utf8",
        ),
      ) as { markdown: string }[];
      for (const entry of cases) same(entry.markdown);
    },
  );
  const boundaries = [
    "a",
    "0",
    "Z",
    "_",
    "*",
    "~",
    "`",
    "$",
    "\\",
    "[",
    "]",
    "(",
    ")",
    "!",
    "<",
    ">",
    "&",
    ";",
    ":",
    "/",
    "@",
    ".",
    "-",
    "+",
    " ",
    "\n",
    "\r",
    "\t",
    "中",
    "🙂",
    "é",
    "\u0301",
  ];
  const words = [
    "abc123",
    "www.example.com",
    "https://x.test/a",
    "foo@example.com",
    "mailto:a@b.com",
    "xmpp:a@b.com/r",
    "ab_cd",
    "__bold__",
    "**text**",
    "[^note]",
    "$x$",
    "`abc`",
    "<i>x</i>",
  ];
  it("retains all lexical boundary combinations, autolinks and inline markers", () => {
    for (const left of boundaries)
      for (const right of boundaries)
        for (const word of words) same(left + word + right);
  });
  it("retains deterministic mixed punctuation and Unicode sequences", () => {
    let seed = 113;
    const random = () =>
      (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    for (let i = 0; i < 2000; i++) {
      let source = "";
      for (let n = 0; n < 24; n++) {
        const parts = random() < 0.55 ? boundaries : words;
        source += parts[Math.floor(random() * parts.length)]!;
      }
      same(source);
    }
  });
  it.each([
    "alpha123 **bold** end789",
    "> ab_cd [link](https://example.com)",
    "| alpha | beta |\n|---|---|\n| one | two |",
    "中文 alpha foo@example.com",
  ])("preserves incremental edits and restored source: %s", (source) => {
    const tree = parser.parse(source);
    for (const at of [0, Math.floor(source.length / 2), source.length]) {
      const insert = "*X9_",
        edited = source.slice(0, at) + insert + source.slice(at);
      const fragments = TreeFragment.applyChanges(TreeFragment.addTree(tree), [
        { fromA: at, toA: at, fromB: at, toB: at + insert.length },
      ]);
      const next = parser.parse(edited, fragments);
      expect(nodes(next)).toEqual(nodes(reference.parse(edited)));
      const restored = TreeFragment.applyChanges(TreeFragment.addTree(next), [
        { fromA: at, toA: at + insert.length, fromB: at, toB: at },
      ]);
      expect(nodes(parser.parse(source, restored))).toEqual(
        nodes(reference.parse(source)),
      );
    }
  });
  it.each([0, 1, 100, 65536])("retains inline offsets at %i", (offset) => {
    expect(
      parser.parseInline("abc123 _text_ foo@example.com 中🙂", offset),
    ).toEqual(
      reference.parseInline("abc123 _text_ foo@example.com 中🙂", offset),
    );
  });
  it("batches long word continuations in the actual application parser", () => {
    let callbacks = 0;
    const observed = parser.configure({
      parseInline: [
        {
          name: "WordDispatchObserver",
          after: "Escape",
          parse() {
            callbacks++;
            return -1;
          },
        },
      ],
    });
    const source = "a".repeat(1_048_576);
    expect(nodes(observed.parse(source))).toEqual(
      nodes(reference.parse(source)),
    );
    expect(callbacks).toBeLessThan(8);
  });
  it("leaves word starts and punctuation to existing parser callbacks", () => {
    const seen: number[] = [];
    const observed = reference.configure([
      plainWordRunSyntax,
      {
        parseInline: [
          {
            name: "BoundaryObserver",
            after: "Escape",
            parse(_context, _next, from) {
              seen.push(from);
              return -1;
            },
          },
        ],
      },
    ]);
    observed.parse("abc def 中🙂 z9");
    expect(seen).toContain(0);
    expect(seen).toContain(3);
    expect(seen).toContain(4);
    expect(seen).toContain(8);
    expect(seen).not.toContain(1);
    expect(seen).not.toContain(5);
  });
  for (let mask = 0; mask < 8; mask++) {
    it(`retains optional footnote/math/header grammar for profile ${mask}`, () => {
      const profile = {
        ...defaultMarkdownProfile,
        features: {
          ...defaultMarkdownProfile.features,
          footnotes: Boolean(mask & 1),
          blockMath: Boolean(mask & 2),
          frontMatter: Boolean(mask & 4),
        },
      };
      const active = createSourceEditorState({
        text: "",
        mode: "source",
        markdownProfile: profile,
      }).facet(language)!.parser as MarkdownParser;
      const original = active.configure(Autolink);
      for (const source of [
        "---\ntitle: abc123\n---\n# alpha123",
        "[^note]: abc123 **bold**\n\ntext[^note]",
        "$$\nabc123 + x\n$$\n\nend789",
        "> - [x] abc123\n>   $$\n>   abc123\n>   $$",
      ])
        same(source, active, original);
    });
  }
});
