import { Marked } from "marked";
import { describe, expect, it } from "vitest";
import { createMarkdownMarkedExtension } from "./extensions.js";

function render(source: string) {
  const parser = new Marked({ async: false });
  parser.use(createMarkdownMarkedExtension(source));
  return parser.parse(source) as string;
}
const ids = (html: string) =>
  [...html.matchAll(/<h[1-6] id="([^"]+)">/gu)].map((m) => m[1]);
const toc = (html: string) =>
  [...html.matchAll(/<li class="md-toc-level-\d"><a href="#([^"]+)">/gu)].map(
    (m) => m[1],
  );

describe.each(["\n", "\r\n"])("actual heading identity with %j", (eol) => {
  it.each([
    ["Setext first\n---\n\n# ATX second", ["setext-first", "atx-second"]],
    [
      "# First\n\nSetext middle\n---\n\n## Last",
      ["first", "setext-middle", "last"],
    ],
    ["# Root\n\n> ## Quoted\n\n## Next", ["root", "quoted", "next"]],
    ["> - ## Inside\n>   Body\n\n# Outside", ["inside", "outside"]],
    ["> [!NOTE]\n> ## Inside\n\n# Outside", ["inside", "outside"]],
    ["Same\n---\n\nSame\n---", ["same", "same-2"]],
    ["# Foo\n\n# Foo\n\n# Foo-2", ["foo", "foo-3", "foo-2"]],
    ["<div>\n# Ghost\n</div>\n\n# Real", ["real"]],
    ["```md\n# Ghost\n```\n\n# Real", ["real"]],
    ["    # Ghost\n\n# Real", ["real"]],
    ["---\ntitle: Demo\n# Ghost\n---\n\n# Real", ["real"]],
    ["[^unused]: Note\n  ## Ghost\n\n# Real", ["real"]],
    ["[^unused]: ## Same\n\n# Same\n\n# Same", ["same", "same-2"]],
  ] as const)("uses each rendered heading for %s", (body, expected) => {
    const source = (
      body.startsWith("---\n")
        ? body.replace("\n\n# Real", "\n\n[toc]\n\n# Real")
        : `[toc]\n\n${body}`
    ).replaceAll("\n", eol);
    const html = render(source);
    const wanted = expected.map((value) => `md-heading-${value}`);
    expect(ids(html)).toEqual(wanted);
    expect(new Set(ids(html)).size).toBe(wanted.length);
    expect(toc(html)).toEqual(wanted);
  });

  it("gives a reachable footnote heading a unique ID without a body TOC entry", () => {
    const html = render(
      "[toc]\n\n# Same\n\nText[^n]\n\n[^n]: ## Same".replaceAll("\n", eol),
    );
    expect(ids(html)).toEqual(["md-heading-same", "md-heading-same-2"]);
    expect(toc(html)).toEqual(["md-heading-same"]);
  });

  it("keeps canonical IDs ahead of conflicting visible-break aliases", () => {
    const html = render(
      "[toc]\n\nLEFT<br>RIGHT\n---\n\n## `LEFT<br>RIGHT`".replaceAll("\n", eol),
    );
    expect(ids(html)).toEqual([
      "md-heading-left-right",
      "md-heading-left-br-right",
    ]);
    expect(toc(html)).toEqual(ids(html));
    const allIds = [...html.matchAll(/\bid="([^"]+)"/gu)].map((m) => m[1]);
    expect(new Set(allIds).size).toBe(allIds.length);
  });

  it("retains an existing non-conflicting ATX legacy alias", () => {
    const html = render(
      "## LEFT<br>RIGHT\n\n## `LEFT<br>RIGHT`".replaceAll("\n", eol),
    );
    expect(ids(html)).toEqual([
      "md-heading-left-right",
      "md-heading-left-br-right",
    ]);
    expect(html).toContain('<span id="md-heading-left-br-right-2"></span>');
  });
});

it("supports explicit lexer/parser callers with mixed headings", () => {
  const source = "[toc]\n\nOne\n---\n\n# Two";
  const parser = new Marked({ async: false });
  parser.use(createMarkdownMarkedExtension(source));
  const html = parser.parser(parser.lexer(source));
  expect(ids(html)).toEqual(["md-heading-one", "md-heading-two"]);
  expect(toc(html)).toEqual(ids(html));
});

it("resets heading identity when reusing a parser for another source", () => {
  const parser = new Marked({ async: false });
  parser.use(createMarkdownMarkedExtension("# First"));
  const first = parser.parse("# First") as string;
  expect(ids(first)).toEqual(["md-heading-first"]);
  const html = parser.parse("[toc]\n\nSecond\n---") as string;
  expect(ids(html)).toEqual(["md-heading-second"]);
  expect(toc(html)).toEqual(ids(html));
  expect(parser.parse("[toc]")).toContain("暂无标题");
});
