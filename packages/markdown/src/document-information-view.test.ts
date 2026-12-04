import { describe, expect, it } from "vitest";
import { Marked } from "marked";
import { readDocumentInformation } from "./document-information.js";
import {
  renderDocumentInformationCover,
  renderDocumentInformationMeta,
  renderDocumentInformationSummary,
} from "./document-information-view.js";
import { createSafeHtmlDocument } from "./export.js";
import {
  createMarkdownMarkedExtension,
  collectMarkdownExtensionRanges,
} from "./extensions.js";
import { defaultMarkdownProfile } from "./profile.js";

const source =
  "---\ntitle: 项目周报\nsubtitle: 阶段二\nauthor: [林川, 苏禾]\ndate: 2026-10-19\nsubject: 进展\ndescription: 项目摘要\nkeywords: [项目, 进展]\nmdeditor-cover: true\n---\n\n# 正文标题\n\n原有正文。";
const information = () => readDocumentInformation(source).information;
describe("document information rendering", () => {
  it("shows a compact reversible editing summary", () => {
    const html = renderDocumentInformationSummary(source);
    expect(html).toContain("文档信息");
    expect(html).toContain("项目周报");
    expect(html).toContain("林川、苏禾 · 2026-10-19");
    expect(html).toContain("导出时显示封面");
    expect(html).not.toContain("title:");
  });
  it("keeps invalid YAML in the source fallback", () => {
    expect(
      renderDocumentInformationSummary("---\ntitle: [bad\n---"),
    ).toBeNull();
  });
  it("never synthesizes a visible cover from a file name", () => {
    expect(
      renderDocumentInformationCover({ ...information(), cover: false }),
    ).toBe("");
    expect(
      renderDocumentInformationCover({
        ...information(),
        title: " ",
        subtitle: "",
        authors: [" "],
        date: "",
      }),
    ).toBe("");
  });
  it("uses authored title, authors and date exactly once", () => {
    const html = renderDocumentInformationCover(information());
    expect(html.match(/项目周报/gu)).toHaveLength(1);
    expect(html).toContain("阶段二");
    expect(html).toContain("林川、苏禾");
    expect(html).toContain("2026-10-19");
  });
  it("escapes source text in the cover, summary and head", () => {
    const evil = '"/><img src=x onerror=bad()>&';
    const info = {
      ...information(),
      title: evil,
      authors: [evil],
      description: evil,
    };
    expect(renderDocumentInformationCover(info)).toContain("&lt;img");
    expect(renderDocumentInformationMeta(info)).toContain(
      'content="&quot;/&gt;&lt;img',
    );
    const html = createSafeHtmlDocument({
      body: renderDocumentInformationCover(info),
      information: info,
      title: "filename.md",
      theme: "paper",
    });
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("default-src 'none'");
  });
  it.each(["styled", "unstyled"] as const)(
    "exports authored properties with %s HTML",
    (style) => {
      const html = createSafeHtmlDocument({
        body: "<p>正文</p>",
        information: information(),
        title: "filename.md",
        theme: "paper",
        style,
      });
      expect(html).toContain("<title>项目周报</title>");
      expect(html).toContain('<meta name="author" content="林川">');
      expect(html).toContain('<meta name="author" content="苏禾">');
      expect(html).toContain('<meta name="keywords" content="项目, 进展">');
      expect(html).toContain('<meta name="description" content="项目摘要">');
      expect(html).not.toContain("title:");
    },
  );
  it("keeps the file title when the authored title is empty", () => {
    const html = createSafeHtmlDocument({
      body: "<p>正文</p>",
      information: { ...information(), title: " " },
      title: "原文件.md",
      theme: "paper",
    });
    expect(html).toContain("<title>原文件.md</title>");
    expect(html).not.toContain('md-document-cover-title">');
  });
  it("supports text-only author/date in print templates", () => {
    const html = createSafeHtmlDocument({
      body: "<p>正文</p>",
      information: information(),
      title: "file",
      theme: "paper",
      printLayout: {
        pageSize: "A4",
        orientation: "portrait",
        margin: "normal",
        pageBreakBetweenTopLevelHeadings: true,
        headerTemplate: "${title} · ${author}",
        footerTemplate: "${date} · ${pageNo}/${pageCount}",
      },
    });
    expect(html).toContain('"项目周报"');
    expect(html).toContain('"林川、苏禾"');
    expect(html).toContain('"2026-10-19"');
    expect(html).toContain("counter(page)");
    expect(html).toContain("counter(pages)");
    expect(html).toContain(".md-document-cover:not(:last-child)");
  });
  it("keeps generic source rendering available while document rendering substitutes only its header", () => {
    const generic = new Marked({ async: false });
    generic.use(createMarkdownMarkedExtension(source));
    expect(generic.parse(source)).toContain("md-front-matter");
    const document = new Marked({ async: false });
    document.use(
      createMarkdownMarkedExtension(
        source,
        defaultMarkdownProfile,
        undefined,
        () => renderDocumentInformationCover(information()),
      ),
    );
    const html = document.parse(source) as string;
    expect(html).not.toContain("title:");
    expect(html).toContain("md-document-cover");
    expect(html).toContain('id="md-heading-正文标题"');
    expect(html).toContain("原有正文。");
  });
  it.each(["---\n---", "---\n...", "---\n\n---"])(
    "recognizes empty front matter consistently: %s",
    (text) => {
      const parser = new Marked({ async: false });
      parser.use(
        createMarkdownMarkedExtension(
          text,
          defaultMarkdownProfile,
          undefined,
          () => "",
        ),
      );
      expect(parser.parse(text)).toBe("");
    },
  );
  it.each(["", "\uFEFF"])(
    "uses the same metadata boundary for rendering, ranges and heading IDs with prefix %s",
    (prefix) => {
      const source =
        prefix +
        "--- \r\ntitle: A\r\ndescription: |\r\n  # GHOST\r\n  ```mermaid\r\n  [toc]\r\n...\r\n\r\n# BODY\r\n\r\n[toc]";
      expect(readDocumentInformation(source).status).toBe("ready");
      const ranges = collectMarkdownExtensionRanges(source);
      expect(ranges.map((range) => range.kind)).toEqual([
        "front-matter",
        "toc",
      ]);
      expect(ranges[0]?.source).toBe(
        source.slice(0, source.indexOf("...\r\n") + 3),
      );
      const parser = new Marked({ async: false });
      parser.use(
        createMarkdownMarkedExtension(
          source,
          defaultMarkdownProfile,
          undefined,
          () => "<p>COVER</p>",
        ),
      );
      const html = parser.parse(source) as string;
      expect(html).toContain('<h1 id="md-heading-body">BODY</h1>');
      expect(html).toContain('href="#md-heading-body"');
      expect(html).not.toContain("ghost");
      expect(html).not.toContain("GHOST");
      expect(html).not.toContain("<h2");
    },
  );
});
