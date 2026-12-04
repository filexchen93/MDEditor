import { Marked } from "marked";
import { describe, expect, it } from "vitest";

import {
  collectMarkdownExtensionRanges,
  createMarkdownMarkedExtension,
} from "./extensions.js";
import { createMarkdownProfile } from "./profile.js";

function render(source: string): string {
  const parser = new Marked({ async: false, gfm: true });
  parser.use(createMarkdownMarkedExtension(source));
  const result = parser.parse(source);
  if (typeof result !== "string") throw new Error("expected sync HTML");
  return result;
}

describe("Tab-padded table delimiter rendering", () => {
  const table =
    "| 名称 | 说明 |\n| :-----\t|\t---: |\n| 中文🙂 | [链接][x] |\n| 尾行 |";
  for (const prefix of ["", "> ", "- ", "> - "]) {
    it(`renders the same table for Tab and space padding in ${prefix || "root"}`, () => {
      const continuation = prefix.replace("- ", "  ");
      const source =
        table
          .split("\n")
          .map((line, index) => (index === 0 ? prefix : continuation) + line)
          .join("\n") + "\n\n[x]: https://example.com";
      const html = render(source);
      expect(html).toContain("<table>");
      expect(html).toBe(render(source.replaceAll("\t", " ")));
      expect(html).toContain('<a href="https://example.com">链接</a>');
    });
  }
  it("keeps the original token raw bytes and body tabs for source maps", () => {
    const source = table.replace("中文🙂", "中\t文🙂");
    const parser = new Marked({ async: false, gfm: true });
    parser.use(createMarkdownMarkedExtension(source));
    const token = parser.lexer(source).find((token) => token.type === "table");
    expect(token?.raw).toBe(source);
    expect(render(source)).toContain("中\t文🙂");
  });
  for (const fence of ["```text", "~~~"]) {
    it(`does not normalize table-like literal code inside ${fence}`, () => {
      const html = render(
        `${fence}\n${table}\n${fence.startsWith("`") ? "```" : "~~~"}`,
      );
      expect(html).not.toContain("<table>");
      expect(html).toContain(":-----\t|\t---:");
    });
  }
  it("does not normalize indented code or invalid delimiter content", () => {
    const code = render(
      table
        .split("\n")
        .map((line) => "    " + line)
        .join("\n"),
    );
    expect(code).not.toContain("<table>");
    expect(code).toContain(":-----\t|\t---:");
    expect(render(table.replace(":-----", ":--x--"))).not.toContain("<table>");
  });
});

describe("Markdown extension derivation", () => {
  it("finds M4 constructs at byte-faithful CRLF offsets", () => {
    const source = [
      "---",
      "title: 示例",
      "---",
      "# 标题",
      "[toc]",
      "> [!WARNING]",
      "> 请谨慎操作。",
      "正文 $x^2$[^来源]",
      "[^来源]: 参考资料",
      "$$",
      "a + b",
      "$$",
    ].join("\r\n");
    const ranges = collectMarkdownExtensionRanges(source);

    expect(ranges.map(({ kind }) => kind)).toEqual([
      "front-matter",
      "toc",
      "alert",
      "inline-math",
      "footnote-reference",
      "footnote-definition",
      "block-math",
    ]);
    for (const range of ranges) {
      expect(source.slice(range.from, range.to)).toBe(range.source);
    }
    expect(ranges.find(({ kind }) => kind === "alert")).toMatchObject({
      alertKind: "warning",
      content: "请谨慎操作。",
    });
    expect(ranges.find(({ kind }) => kind === "block-math")?.content).toBe(
      "a + b",
    );
  });

  it("does not derive disabled features or syntax inside code", () => {
    const source = "`$inline$`\n\n```text\n[toc]\n$inside$\n```\n\n$outside$";
    const disabled = createMarkdownProfile({ inlineMath: false });

    expect(
      collectMarkdownExtensionRanges(source)
        .filter(({ kind }) => kind === "inline-math")
        .map(({ content }) => content),
    ).toEqual(["outside"]);
    expect(
      collectMarkdownExtensionRanges(source, disabled).some(
        ({ kind }) => kind === "inline-math",
      ),
    ).toBe(false);
  });
});

describe("Marked profile extension", () => {
  it("renders front matter, TOC, alerts, math and Mermaid deterministically", () => {
    const source = [
      "---",
      "title: Demo",
      "---",
      "[toc]",
      "# Intro",
      "> [!NOTE]",
      "> **Safe** body",
      "Inline $x < y$.",
      "$$",
      "a < b",
      "$$",
      "```mermaid",
      "flowchart LR",
      "A --> B",
      "```",
    ].join("\n");
    const html = render(source);

    expect(html).toContain('class="md-front-matter"');
    expect(html).toContain('class="md-toc"');
    expect(html).toContain('href="#md-heading-intro"');
    expect(html).toContain('<h1 id="md-heading-intro">Intro</h1>');
    expect(html).toContain('class="md-alert md-alert-note"');
    expect(html).toContain("<strong>Safe</strong>");
    expect(html).toContain('class="md-math md-math-inline"');
    expect(html).toContain("x &lt; y");
    expect(html).toContain('class="md-math md-math-block"');
    expect(html).toContain('class="md-diagram md-diagram-mermaid"');
  });

  it("collects referenced footnotes with stable Unicode-safe backlinks", () => {
    const html = render(
      "正文[^来源]，再次引用[^来源]。\n\n[^来源]: **参考**资料。",
    );

    expect(html).toContain('class="md-footnote-ref"');
    expect(html).toContain('href="#md-footnote-u6765-u6e90"');
    expect(html).toContain('id="md-footnote-u6765-u6e90"');
    expect(html).toContain("<strong>参考</strong>资料。");
    expect(html.match(/md-footnote-backref/gu)).toHaveLength(2);
  });

  it("numbers notes by their first rendered reference without gaps from unused definitions", () => {
    const source =
      "先看[^乙]，再看[^甲]，重复[^乙]。\n\n[^unused]: 未引用\n\n[^甲]: 第一份定义\n\n[^乙]: 第二份定义";
    const html = render(source);
    expect(
      [
        ...html.matchAll(
          /<sup class="md-footnote-ref"[^>]*><a[^>]*>(\d+)<\/a><\/sup>/gu,
        ),
      ].map((match) => match[1]),
    ).toEqual(["1", "2", "1"]);
    expect(
      [...html.matchAll(/<li id="md-footnote-([^"]+)">/gu)].map(
        (match) => match[1],
      ),
    ).toEqual(["u4e59", "u7532"]);
    expect(html).not.toContain("未引用");
  });

  it("does not render hidden note content or let it consume numbers and backlinks", () => {
    const html = render(
      "[^unused]: 隐藏内容[^b]\n\n正文[^a]。\n\n[^a]: 可见注释\n\n[^b]: 隐藏依赖",
    );
    expect(html.match(/class="md-footnote-ref"/gu)).toHaveLength(1);
    expect(html.match(/class="md-footnote-backref"/gu)).toHaveLength(1);
    expect(html).toContain('href="#md-footnote-a">1</a>');
    expect(html).not.toContain("隐藏内容");
    expect(html).not.toContain("隐藏依赖");
  });

  it.each([
    ["![图[^x]](pixel.png)", '<img src="pixel.png" alt="图[^x]">'],
    [
      "[标题[^x]](https://example.com)",
      '<a href="https://example.com">标题[^x]</a>',
    ],
  ])(
    "does not turn image or link labels into references: %s",
    (literal, expected) => {
      const html = render(
        `${literal}，正文[^a]。\n\n[^x]: 隐藏候选\n\n[^a]: 有效正文`,
      );
      expect(html).toContain(expected);
      expect(html.match(/class="md-footnote-ref"/gu)).toHaveLength(1);
      expect(html).toContain('href="#md-footnote-a">1</a>');
      expect(html).not.toContain("隐藏候选");
    },
  );

  it("numbers all body references before references reached inside a note", () => {
    const html = render(
      "[^a]: 注释 A 引用[^b]\n\n正文[^a]和[^c]。\n\n[^b]: 注释 B\n\n[^c]: 注释 C",
    );
    expect(
      [
        ...html.matchAll(
          /<sup class="md-footnote-ref"[^>]*><a[^>]*>(\d+)<\/a><\/sup>/gu,
        ),
      ].map((match) => match[1]),
    ).toEqual(["1", "2", "3"]);
    expect(
      [...html.matchAll(/<li id="md-footnote-([^"]+)">/gu)].map(
        (match) => match[1],
      ),
    ).toEqual(["a", "c", "b"]);
    expect(html).toContain("注释 B");
  });

  it.each([
    ["正文[^a]\n\n[^a]: 自引用[^a]", ["1", "1"], ["a"]],
    [
      "正文[^a]\n\n[^a]: A 引用[^b]\n\n[^b]: B 引用[^a]",
      ["1", "2", "1"],
      ["a", "b"],
    ],
  ])(
    "renders reachable cyclic note links once with valid backlinks: %s",
    (source, expectedNumbers, expectedIds) => {
      const html = render(source);
      expect(
        [
          ...html.matchAll(
            /<sup class="md-footnote-ref"[^>]*><a[^>]*>(\d+)<\/a><\/sup>/gu,
          ),
        ].map((match) => match[1]),
      ).toEqual(expectedNumbers);
      expect(
        [...html.matchAll(/<li id="md-footnote-([^"]+)">/gu)].map(
          (match) => match[1],
        ),
      ).toEqual(expectedIds);
      const ids = [...html.matchAll(/\bid="([^"]+)"/gu)].map(
        (match) => match[1],
      );
      expect(new Set(ids).size).toBe(ids.length);
      for (const target of html.matchAll(/\bhref="#([^"]+)"/gu))
        expect(ids).toContain(target[1]);
    },
  );

  it("ignores an unreachable cycle instead of adding notes or back links", () => {
    expect(render("正文\n\n[^a]: A[^b]\n\n[^b]: B[^a]")).toBe("<p>正文</p>\n");
  });

  it("ignores escaped, code and unresolved markers when numbering real notes", () => {
    const html = render(
      "\\[^unused] 与 `[^unused]` 和[^missing]，有效[^a]。\n\n[^unused]: 无用\n\n[^a]: 有效内容",
    );
    expect(html.match(/class="md-footnote-ref"/gu)).toHaveLength(1);
    expect(html).toContain('href="#md-footnote-a">1</a>');
    expect(html).toContain("[^missing]");
    expect(html).not.toContain("无用");
  });

  it("uses the first case-insensitive definition and keeps rich note content", () => {
    const html = render(
      "正文[^Ab]和[^aB]。\n\n[^AB]: **第一条**与[链接](https://example.com)\n\n    第二段\n\n[^ab]: 重复内容",
    );
    expect(html.match(/class="md-footnote-ref"/gu)).toHaveLength(2);
    expect(html.match(/<li id="md-footnote-/gu)).toHaveLength(1);
    expect(html.match(/>1<\/a><\/sup>/gu)).toHaveLength(2);
    expect(html).toContain("<strong>第一条</strong>");
    expect(html).toContain("<p>第二段</p>");
    expect(html).not.toContain("重复内容");
  });

  it("keeps the outer first definition when its content repeats the identifier", () => {
    const html = render("正文[^a]\n\n[^a]: 外层定义\n\n    [^a]: 内层重复");
    expect(html).toContain("外层定义");
    expect(html).not.toContain("内层重复");
  });
  it.each(["\n", "\r\n"])(
    "keeps blank-separated paragraphs inside footnotes with %j endings",
    (newline) => {
      const source = [
        "正文[^a]",
        "",
        "[^a]: 首段",
        "",
        "    第二段",
        "",
        "    - 项目",
        "",
        "后文",
      ].join(newline);
      const range = collectMarkdownExtensionRanges(source).find(
        (item) => item.kind === "footnote-definition",
      )!;
      expect(range.content).toBe("首段\n\n第二段\n\n- 项目");
      expect(source.slice(range.from, range.to)).toBe(range.source);
      expect(range.source).not.toContain("后文");
      const html = render(source);
      expect(html).toContain("<p>第二段</p>");
      expect(html).toContain("<li>项目</li>");
      expect(html.indexOf("后文")).toBeLessThan(
        html.indexOf('class="md-footnotes"'),
      );
      expect(html).not.toContain("<pre><code>第二段");
    },
  );
});
