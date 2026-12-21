import createDOMPurify from "dompurify";
import {
  codeHighlightLimits,
  codeLanguageForInfo,
  highlightCode,
} from "@mdeditor/code-syntax";
import { validImageWidth } from "./image-presentation.js";
import { Marked, Renderer, type Token, type TokensList } from "marked";
import {
  previewListItemLines,
  previewTableRowLines,
  type PreviewLineRange,
} from "./preview-table-lines.js";
import { plainTextFromFragment } from "./plain-text.js";

import { createMarkdownMarkedExtension } from "./extensions.js";
import { compileDocumentCss } from "./document-css.js";
import { preserveConsecutiveSpaces } from "./render-whitespace.js";
import {
  chunkLongHtmlText,
  maximumUnchunkedHtmlText,
} from "./html-text-chunks.js";
import { defaultMarkdownProfile, type MarkdownProfile } from "./profile.js";
import {
  readDocumentInformation,
  type DocumentInformation,
} from "./document-information.js";
import {
  renderDocumentInformationCover,
  renderDocumentInformationMeta,
} from "./document-information-view.js";

export type ExportTheme = "paper" | "dark";
export type HtmlExportStyle = "styled" | "unstyled";
export type PrintPageSize = "A4" | "Letter";
export type PrintOrientation = "portrait" | "landscape";
export type PrintMargin = "normal" | "narrow" | "wide";

export interface PrintLayoutOptions {
  readonly pageSize: PrintPageSize;
  readonly orientation: PrintOrientation;
  readonly margin: PrintMargin;
  readonly pageBreakBetweenTopLevelHeadings: boolean;
  readonly headerTemplate: string;
  readonly footerTemplate: string;
}

export interface MarkdownRenderOptions {
  readonly documentInformation?: "document" | "source";
  readonly preserveSoftLineBreaks?: boolean;
  readonly preserveConsecutiveSpaces?: boolean;
}

export interface StandaloneHtmlOptions extends MarkdownRenderOptions {
  readonly source: string;
  readonly title: string;
  readonly theme: ExportTheme;
  readonly style?: HtmlExportStyle;
  readonly printLayout?: PrintLayoutOptions;
  readonly profile?: MarkdownProfile;
  readonly documentThemeCss?: string;
  readonly trustedDocumentCss?: string;
}

export interface SafeHtmlDocumentOptions {
  readonly information?: DocumentInformation;
  readonly body: string;
  readonly title: string;
  readonly theme: ExportTheme;
  readonly style?: HtmlExportStyle;
  readonly printLayout?: PrintLayoutOptions;
  readonly documentThemeCss?: string;
  readonly trustedDocumentCss?: string;
}

export type SafeHtmlImageResolver = (source: string) => Promise<string | null>;
export interface ResolvedMermaidDiagram {
  readonly dataUrl: string;
  readonly parts: readonly {
    readonly dataUrl: string;
    readonly widthPoints: number;
    readonly heightPoints: number;
  }[];
}
export type SafeHtmlMermaidResolver = (
  source: string,
  canPaginate?: boolean,
  precedingHtml?: () => string,
) => Promise<string | ResolvedMermaidDiagram>;
export type SafeHtmlMathResolver = (
  source: string,
  displayMode: boolean,
) => Promise<string>;

export interface SafeHtmlResourceResolvers {
  readonly math: SafeHtmlMathResolver;
  readonly mermaid: SafeHtmlMermaidResolver;
  readonly image: SafeHtmlImageResolver;
}

const maximumResolvedImageCount = 512;
const maximumResolvedImageCharacters = 128 * 1024 * 1024;
const maximumResolvedMermaidCount = 64;
const maximumResolvedMermaidCharacters = 64 * 1024 * 1024;
const maximumResolvedMathCount = 512;
const maximumResolvedMathCharacters = 32 * 1024 * 1024;
const mathMlNamespace = "http://www.w3.org/1998/Math/MathML";

const allowedTags = [
  "a",
  "abbr",
  "b",
  "blockquote",
  "br",
  "code",
  "del",
  "details",
  "div",
  "em",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "hr",
  "i",
  "img",
  "input",
  "kbd",
  "li",
  "mark",
  "ol",
  "p",
  "pre",
  "nav",
  "s",
  "strike",
  "strong",
  "sub",
  "section",
  "span",
  "summary",
  "sup",
  "table",
  "tbody",
  "td",
  "th",
  "thead",
  "tr",
  "ul",
  "u",
] as const;

const allowedAttributes = [
  "align",
  "alt",
  "checked",
  "class",
  "disabled",
  "href",
  "width",
  "height",
  "id",
  "rel",
  "src",
  "target",
  "title",
  "type",
] as const;

const defaultPrintLayout: PrintLayoutOptions = {
  pageSize: "A4",
  orientation: "portrait",
  margin: "normal",
  pageBreakBetweenTopLevelHeadings: false,
  headerTemplate: "",
  footerTemplate: "",
};

const printMargins: Readonly<Record<PrintMargin, string>> = {
  narrow: "10mm",
  normal: "20mm",
  wide: "30mm",
};

function escapeCssString(value: string): string {
  return [...value]
    .map((character) => {
      if (character === "\\") return "\\\\";
      if (character === '"') return '\\"';
      if (character === "<") return "\\3c ";
      if (character === ">") return "\\3e ";
      const codePoint = character.codePointAt(0) ?? 0;
      if (codePoint <= 0x1f || codePoint === 0x7f) return " ";
      return character;
    })
    .join("");
}

function createPrintContent(
  template: string,
  title: string,
  information?: DocumentInformation,
): string {
  const content: string[] = [];
  const tokenPattern =
    /\$\{(title|author|date|pageNo|pageCount|totalPages)\}/gu;
  let cursor = 0;

  for (const match of template.matchAll(tokenPattern)) {
    const index = match.index ?? cursor;
    const literal = template.slice(cursor, index);
    if (literal !== "") content.push(`"${escapeCssString(literal)}"`);
    const token = match[1];
    if (token === "title") {
      content.push(`"${escapeCssString(title)}"`);
    } else if (token === "author" || token === "date") {
      content.push(
        `"${escapeCssString(token === "author" ? (information?.authors.join("、") ?? "") : (information?.date ?? ""))}"`,
      );
    } else if (token === "pageNo") {
      content.push("counter(page)");
    } else {
      content.push("counter(pages)");
    }
    cursor = index + match[0].length;
  }

  const remainder = template.slice(cursor);
  if (remainder !== "") content.push(`"${escapeCssString(remainder)}"`);
  return content.join(" ") || '""';
}

function createPrintMarginBox(
  position: "top-center" | "bottom-center",
  template: string,
  title: string,
  information?: DocumentInformation,
): string {
  if (template === "") return "";
  return `
  @${position} {
    content: ${createPrintContent(template, title, information)};
    color: #555;
    font: 9pt/1.2 Inter, "Microsoft YaHei", "Noto Sans SC", "Microsoft YaHei UI", system-ui, sans-serif;
  }`;
}

function createExportStyles(
  printLayout: PrintLayoutOptions,
  title: string,
  theme: ExportTheme,
  information?: DocumentInformation,
): string {
  const pageDimensions =
    printLayout.pageSize === "A4" ? [210, 297] : [215.9, 279.4];
  const pageHeight =
    pageDimensions[printLayout.orientation === "portrait" ? 1 : 0]!;
  const figureHeight = Number(
    (
      pageHeight -
      2 * Number.parseFloat(printMargins[printLayout.margin])
    ).toFixed(2),
  );
  const automaticPageBreakRule = printLayout.pageBreakBetweenTopLevelHeadings
    ? `
  body > h1 ~ h1, body > .md-footnotes { break-before: page; page-break-before: always; }`
    : "";
  const headerRule = createPrintMarginBox(
    "top-center",
    printLayout.headerTemplate,
    title,
    information,
  );
  const footerRule = createPrintMarginBox(
    "bottom-center",
    printLayout.footerTemplate,
    title,
    information,
  );
  const pageRule =
    headerRule === "" && footerRule === ""
      ? `@page { size: ${printLayout.pageSize} ${printLayout.orientation}; margin: ${printMargins[printLayout.margin]}; }`
      : `@page {
  size: ${printLayout.pageSize} ${printLayout.orientation};
  margin: ${printMargins[printLayout.margin]};${headerRule}${footerRule}
}`;
  return `
:root { color-scheme: ${theme === "dark" ? "dark" : "light"}; }
* { box-sizing: border-box; }
html { background: ${theme === "dark" ? "#1d1c1a" : "#f4f0e7"}; }
body {
  max-width: 860px;
  margin: 0 auto;
  padding: 56px 48px 96px;
  color: #292722;
  background: #fffaf0;
  font: 16px/1.72 Inter, "Microsoft YaHei", "Noto Sans SC", "Microsoft YaHei UI", system-ui, sans-serif;
  overflow-wrap: anywhere;
}
body[data-theme="dark"] { color: #e4ddd3; background: #292724; }
h1, h2, h3, h4, h5, h6 { margin: 1.6em 0 .6em; line-height: 1.25; }
h1, h2 { padding-bottom: .28em; border-bottom: 1px solid #d9d2c5; }
a { color: #825034; }
body[data-theme="dark"] a { color: #e0a47d; }
mark { color: inherit; background: #ffe08a; border-radius: 2px; }
body[data-theme="dark"] mark { background: #675120; }
blockquote { margin-inline: 0; padding: .1em 1em; color: #6d675d; border-left: 4px solid #c5aa91; }
body[data-theme="dark"] blockquote { color: #b8aea2; }
.md-alert-title { margin: 0 0 .35em; font-weight: 700; }
.md-alert-note { border-left-color: #3b82f6; }
.md-alert-tip { border-left-color: #16a34a; }
.md-alert-important { border-left-color: #8b5cf6; }
.md-alert-warning { border-left-color: #d97706; }
.md-alert-caution { border-left-color: #dc2626; }
.md-front-matter { border-style: dashed; }
.md-document-cover { padding: 3rem 0; margin: 0 0 2rem; text-align: center; border-bottom: 1px solid #d9d2c5; }
.md-document-cover .md-document-cover-title { margin: 0 0 .6em; padding: 0; border: 0; font-size: 2.2em; white-space: pre-line; }
.md-document-cover-subtitle { font-size: 1.2em; white-space: pre-line; }
.md-document-cover-authors { margin-top: 2em; }
.md-toc { margin: 1.25em 0; padding: .8em 1em; border: 1px solid #d9d2c5; border-radius: 6px; }
.md-toc ol { margin: 0; padding-left: 1.4em; }
.md-toc-level-2 { margin-left: 1em; }
.md-toc-level-3, .md-toc-level-4, .md-toc-level-5, .md-toc-level-6 { margin-left: 2em; }
.md-math { overflow-x: auto; }
.md-math-inline { display: inline; }
.md-math-inline code { background: transparent; }
.md-math-block { margin: 1em 0; padding: .8em 1em; text-align: center; }
.md-diagram-mermaid { margin: 1.25em 0; overflow-x: auto; text-align: center; }
.md-diagram-mermaid img { display: inline-block; max-width: 100%; height: auto; }
.md-diagram-pages { display: none; }
.md-footnotes { margin-top: 2.5em; font-size: .92em; }
.md-footnote-ref { line-height: 0; }
.md-footnote-backref { margin-left: .4em; }
code, pre { font-family: "Cascadia Code", "SFMono-Regular", Consolas, monospace; }
code { padding: .12em .3em; border-radius: 4px; background: #eee5d9; white-space: break-spaces; }
pre { overflow: auto; padding: 1em; border: 1px solid #d9d2c5; border-radius: 6px; background: #f7efe4; }
pre code { padding: 0; background: transparent; white-space: inherit; }
body[data-theme="dark"] code { background: #38312c; }
body[data-theme="dark"] pre { border-color: #514a43; background: #211f1d; }
body[data-theme="dark"] pre code { background: transparent; }
pre code.md-code-highlight .cm-code-keyword { color: #8d3f55; font-weight: 650; }
pre code.md-code-highlight .cm-code-string { color: #537342; }
pre code.md-code-highlight .cm-code-literal { color: #87551f; }
pre code.md-code-highlight .cm-code-comment { color: #6d675d; font-style: italic; }
pre code.md-code-highlight :is(.cm-code-definition, .cm-code-function) { color: #3e6680; }
body[data-theme="dark"] pre code.md-code-highlight .cm-code-keyword { color: #e18aa4; }
body[data-theme="dark"] pre code.md-code-highlight .cm-code-string { color: #a7c98c; }
body[data-theme="dark"] pre code.md-code-highlight .cm-code-literal { color: #deb174; }
body[data-theme="dark"] pre code.md-code-highlight .cm-code-comment { color: #918a82; }
body[data-theme="dark"] pre code.md-code-highlight :is(.cm-code-definition, .cm-code-function) { color: #8dbbd6; }
table { width: 100%; border-collapse: collapse; }
th, td { padding: .5em .7em; border: 1px solid #d9d2c5; text-align: left; }
td { max-width: 24em; }
th[align="center"], td[align="center"] { text-align: center; }
th[align="right"], td[align="right"] { text-align: right; }
body[data-theme="dark"] th, body[data-theme="dark"] td { border-color: #514a43; }
img { max-width: 100%; height: auto; }
input[type="checkbox"] { margin-right: .45em; }
.page-break { display: none; }
${pageRule}
@media print {
  :root { color-scheme: light; }
  html, body, body[data-theme="dark"] { color: #111; background: #fff; }
  body { max-width: none; margin: 0; padding: 0; }
  body > :is(h1,h2,h3,h4,h5,h6):first-child { margin-top: 0; }
  .md-document-cover { padding: 40mm 0 30mm; margin: 0; border: 0; break-inside: avoid; }
  .md-document-cover:not(:last-child) { break-after: page; page-break-after: always; }
  .md-document-cover .md-document-cover-title { break-before: auto; }
  a, body[data-theme="dark"] a { color: inherit; text-decoration: underline; }
  mark, body[data-theme="dark"] mark { background: #ffe08a; }
  body[data-theme="dark"] blockquote { color: #555; }
  pre, code, body[data-theme="dark"] pre, body[data-theme="dark"] code { color: #111; background: #f5f5f5; }
  body[data-theme="dark"] pre code.md-code-highlight .cm-code-keyword { color: #8d3f55; }
  body[data-theme="dark"] pre code.md-code-highlight .cm-code-string { color: #537342; }
  body[data-theme="dark"] pre code.md-code-highlight .cm-code-literal { color: #87551f; }
  body[data-theme="dark"] pre code.md-code-highlight .cm-code-comment { color: #6d675d; }
  body[data-theme="dark"] pre code.md-code-highlight :is(.cm-code-definition, .cm-code-function) { color: #3e6680; }
  /* Keep discarded page-break fragments out of tagged PDF heading text. */
  h1, h2, h3, h4, h5, h6 { break-inside: avoid; break-after: avoid-page; overflow-y: clip; }
  img { break-inside: avoid; max-height: calc(${figureHeight}mm - 2.5em); object-fit: contain; }
  .md-diagram-mermaid { overflow: visible; line-height: 0; break-inside: avoid; }
  .md-diagram-mermaid img { width: auto; }
  .md-diagram-paginated { break-inside: auto; margin: 0; }
  .md-diagram-paginated > .md-diagram-original { display: none; }
  .md-diagram-paginated > .md-diagram-pages { display: block; }
  .md-diagram-part { break-inside: avoid; line-height: 0; margin: 0; padding: 0; }
  .md-diagram-part-caption { font-size: 9pt; line-height: 1.1; margin: 0 auto 3pt; color: #666; text-align: left; }
  .md-diagram-part-image { line-height: 0; margin: 0; padding: 0; }
  p, pre, blockquote { orphans: 3; widows: 3; }
  pre, blockquote, table { break-inside: auto; }
  pre { max-width: 100%; overflow: visible; white-space: pre-wrap; overflow-wrap: anywhere; }
  pre code { white-space: inherit; }
  thead { display: table-header-group; }
  tr { break-inside: avoid; }
  .page-break { display: block; break-after: page; page-break-after: always; }${automaticPageBreakRule}
}
`;
}

function hasControlCharacters(value: string): boolean {
  return [...value].some((character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    return codePoint <= 0x1f || codePoint === 0x7f;
  });
}

function sanitizeLink(value: string): string | null {
  const candidate = value.trim();
  if (candidate === "" || hasControlCharacters(candidate)) return null;
  const protocol = /^([a-z][a-z0-9+.-]*):/iu.exec(candidate)?.[1];
  return protocol === undefined ||
    ["http", "https", "mailto"].includes(protocol)
    ? candidate
    : null;
}

function sanitizeImage(value: string): string | null {
  const candidate = value.trim();
  if (candidate === "" || hasControlCharacters(candidate)) return null;
  if (/^data:/iu.test(candidate)) {
    return /^data:image\/(?:avif|gif|jpeg|png|webp);base64,[a-z0-9+/]+=*$/iu.test(
      candidate,
    )
      ? candidate
      : null;
  }
  const protocol = /^([a-z][a-z0-9+.-]*):/iu.exec(candidate)?.[1];
  return protocol === undefined || protocol === "http" || protocol === "https"
    ? candidate
    : null;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function sanitizeRenderedMarkdownTemplate(
  dirtyHtml: string,
  browserWindow: Window & typeof globalThis = window,
): HTMLTemplateElement {
  const purifier = createDOMPurify(browserWindow);
  const clean = purifier.sanitize(dirtyHtml, {
    ALLOWED_ATTR: [...allowedAttributes],
    ALLOWED_TAGS: [...allowedTags],
    ALLOW_ARIA_ATTR: false,
    ALLOW_DATA_ATTR: false,
    FORBID_ATTR: ["style", "srcset"],
    SANITIZE_NAMED_PROPS: true,
  });
  const template = browserWindow.document.createElement("template");
  template.innerHTML = clean;
  template.content.querySelectorAll("[width], [height]").forEach((element) => {
    if (element.localName !== "img") {
      element.removeAttribute("width");
      element.removeAttribute("height");
    }
  });

  const ids = new Map<string, string>();
  const safeIdPrefix = "user-content-";
  for (const target of template.content.querySelectorAll<HTMLElement>("[id]")) {
    if (!ids.has(target.id)) ids.set(target.id, target.id);
    if (target.id.startsWith(safeIdPrefix)) {
      const originalId = target.id.slice(safeIdPrefix.length);
      if (!ids.has(originalId)) ids.set(originalId, target.id);
    }
  }
  template.content
    .querySelectorAll<HTMLAnchorElement>("a[href]")
    .forEach((link) => {
      const href = sanitizeLink(link.getAttribute("href") ?? "");
      if (href === null) {
        link.removeAttribute("href");
        link.removeAttribute("target");
        link.removeAttribute("rel");
        return;
      }
      if (href.startsWith("#")) {
        const fragment = href.slice(1);
        let decoded = fragment;
        // Marked encodes Unicode in hrefs, while DOMPurify prefixes literal IDs.
        if (fragment.includes("%")) {
          try {
            decoded = decodeURIComponent(fragment);
          } catch {
            // Preserve malformed percent escapes as literal fragment text.
          }
        }
        const name = decoded.normalize("NFKC").toLocaleLowerCase();
        const target =
          ids.get(fragment) ??
          ids.get(decoded) ??
          (name
            ? ids.get(
                name.startsWith("md-heading-") ? name : `md-heading-${name}`,
              )
            : undefined);
        link.setAttribute("href", `#${target ?? fragment}`);
        link.removeAttribute("target");
        link.removeAttribute("rel");
        return;
      }
      link.setAttribute("href", href);
      link.setAttribute("target", "_blank");
      link.setAttribute("rel", "noopener noreferrer");
    });

  template.content
    .querySelectorAll<HTMLImageElement>("img")
    .forEach((image) => {
      const source = sanitizeImage(image.getAttribute("src") ?? "");
      if (source === null) image.removeAttribute("src");
      else image.setAttribute("src", source);
      for (const name of ["width", "height"]) {
        const value = image.getAttribute(name);
        if (
          !validImageWidth(value) ||
          (name === "height" && value?.endsWith("%"))
        )
          image.removeAttribute(name);
      }
    });

  template.content
    .querySelectorAll<HTMLInputElement>("input")
    .forEach((input) => {
      if (input.type !== "checkbox") {
        input.remove();
        return;
      }
      input.disabled = true;
    });

  template.content
    .querySelectorAll<HTMLTableCellElement>("th[align], td[align]")
    .forEach((cell) => {
      const alignment = cell.getAttribute("align")?.toLocaleLowerCase();
      if (
        alignment === "left" ||
        alignment === "center" ||
        alignment === "right"
      ) {
        cell.setAttribute("align", alignment);
      } else {
        cell.removeAttribute("align");
      }
    });

  return template;
}

export function sanitizeRenderedMarkdown(
  dirtyHtml: string,
  browserWindow: Window & typeof globalThis = window,
): string {
  return sanitizeRenderedMarkdownTemplate(dirtyHtml, browserWindow).innerHTML;
}

export function renderedMarkdownToPlainText(
  dirtyHtml: string,
  browserWindow: Window & typeof globalThis = window,
): string {
  return plainTextFromFragment(
    sanitizeRenderedMarkdownTemplate(dirtyHtml, browserWindow).content,
  );
}

export function renderMarkdownToSafeHtml(
  source: string,
  browserWindow: Window & typeof globalThis = window,
  profile: MarkdownProfile = defaultMarkdownProfile,
  previewSourceMap = false,
  options: MarkdownRenderOptions = {},
): string {
  const parser = new Marked({
    async: false,
    breaks: options.preserveSoftLineBreaks === true,
    gfm: true,
    pedantic: false,
  });
  let prefix = previewSourceMap
    ? `md-preview-${browserWindow.crypto.randomUUID()}`
    : "";
  const codeTexts: {
    readonly text: string;
    readonly language: string | undefined;
    readonly highlight: boolean;
  }[] = [];
  let highlightCandidates = 0;
  const information =
    options.documentInformation === "source"
      ? null
      : readDocumentInformation(source, profile);
  let informationRendered = false;
  parser.use(
    createMarkdownMarkedExtension(
      source,
      profile,
      (html, text, language, block) => {
        const highlight =
          block === true &&
          text.length <= codeHighlightLimits.charactersPerBlock &&
          highlightCandidates < codeHighlightLimits.blocksPerDocument &&
          codeLanguageForInfo(language ?? "") !== null;
        if (!previewSourceMap && !highlight) return html;
        if (highlight) highlightCandidates += 1;
        if (prefix === "")
          prefix = `md-code-${browserWindow.crypto.randomUUID()}`;
        const index = codeTexts.push({ text, language, highlight }) - 1;
        return html.replace("<code", `<code id="${prefix}-code-${index}"`);
      },
      () => {
        if (information?.status !== "ready" || informationRendered)
          return undefined;
        informationRendered = true;
        return renderDocumentInformationCover(information.information);
      },
    ),
  );
  const ranges: { readonly from: number; readonly to: number }[] = [];
  const previewRows: number[] = [];
  const previewListItems: PreviewLineRange[] = [];
  if (previewSourceMap) {
    const normalized = source.replaceAll("\r\n", "\n").replaceAll("\r", "\n");
    const tableRenderer = new Renderer();
    let tableLines = new WeakMap<Token, readonly number[]>();
    let listItemLines = new WeakMap<Token, PreviewLineRange>();
    let renderingRows: readonly number[] | undefined;
    let renderingRow = 0;
    parser.use({
      renderer: {
        table(token) {
          const previousRows = renderingRows;
          const previousRow = renderingRow;
          renderingRows = tableLines.get(token);
          renderingRow = 0;
          try {
            return tableRenderer.table.call(this, token);
          } finally {
            renderingRows = previousRows;
            renderingRow = previousRow;
          }
        },
        tablerow(token) {
          const html = tableRenderer.tablerow.call(this, token);
          const line = renderingRows?.[renderingRow++];
          if (line === undefined) return html;
          const index = previewRows.push(line) - 1;
          return html.replace(/^<tr>/u, `<tr id="${prefix}-row-${index}">`);
        },
        listitem(token) {
          const html = tableRenderer.listitem.call(this, token);
          const range = listItemLines.get(token);
          if (range === undefined) return html;
          const index = previewListItems.push(range) - 1;
          return html.replace(
            /^<li(?=[ >])/u,
            `<li id="${prefix}-item-${index}"`,
          );
        },
      },
      extensions: [
        {
          name: "mdPreviewBlock",
          renderer(token) {
            const block = token as Token & { tokens: Token[]; index: number };
            const content = this.parser.parse(block.tokens);
            return content === ""
              ? ""
              : `<div id="${prefix}-${block.index}" class="md-preview-block">${content}</div>`;
          },
        },
      ],
      hooks: {
        processAllTokens(tokens) {
          tableLines = previewTableRowLines(normalized, tokens);
          listItemLines = previewListItemLines(normalized, tokens);
          let cursor = 0;
          let currentLine = 1;
          const mapped = tokens.map((token) => {
            const found = normalized.indexOf(token.raw, cursor);
            const from = found < 0 ? cursor : found;
            const startLine =
              currentLine +
              normalized.slice(cursor, from).split("\n").length -
              1;
            currentLine = startLine + token.raw.split("\n").length - 1;
            cursor = from + token.raw.length;
            if (token.type === "space" || token.type === "def") return token;
            const index = ranges.length;
            const lineCount = token.raw.replace(/\n+$/u, "").split("\n").length;
            ranges.push({ from: startLine, to: startLine + lineCount });
            return {
              type: "mdPreviewBlock",
              raw: token.raw,
              tokens: [token],
              index,
            };
          }) as TokensList;
          mapped.links = (tokens as TokensList).links ?? {};
          return mapped;
        },
      },
    });
  }
  const rendered = parser.parse(source);
  if (typeof rendered !== "string") {
    throw new Error("Markdown 导出渲染器返回了无效结果");
  }
  const template = sanitizeRenderedMarkdownTemplate(rendered, browserWindow);
  if (rendered.length > maximumUnchunkedHtmlText)
    chunkLongHtmlText(template.content);
  if (
    !previewSourceMap &&
    options.preserveConsecutiveSpaces !== true &&
    codeTexts.length === 0
  )
    return template.innerHTML;
  if (options.preserveConsecutiveSpaces === true)
    preserveConsecutiveSpaces(template.content);
  let remainingCharacters: number = codeHighlightLimits.charactersPerDocument;
  let remainingMilliseconds: number =
    codeHighlightLimits.millisecondsPerDocument;
  let remainingSpans: number = codeHighlightLimits.spansPerDocument;
  for (const [index, entry] of codeTexts.entries()) {
    const code = template.content.getElementById(
      `user-content-${prefix}-code-${index}`,
    );
    if (code === null) continue;
    code.removeAttribute("id");
    if (previewSourceMap) code.dataset.mdCodeText = entry.text;
    const text = code.textContent ?? "";
    if (
      !entry.highlight ||
      text.length > remainingCharacters ||
      remainingMilliseconds <= 0 ||
      remainingSpans <= 0
    )
      continue;
    remainingCharacters -= text.length;
    const started = performance.now();
    const spans = highlightCode(text, entry.language, remainingMilliseconds);
    if (spans === null || spans.length === 0 || spans.length > remainingSpans) {
      remainingMilliseconds -= performance.now() - started;
      continue;
    }
    const fragment = browserWindow.document.createDocumentFragment();
    let cursor = 0;
    for (const span of spans) {
      fragment.append(
        browserWindow.document.createTextNode(text.slice(cursor, span.from)),
      );
      const token = browserWindow.document.createElement("span");
      token.className = span.className;
      token.textContent = text.slice(span.from, span.to);
      fragment.append(token);
      cursor = span.to;
    }
    fragment.append(browserWindow.document.createTextNode(text.slice(cursor)));
    code.replaceChildren(fragment);
    code.classList.add("md-code-highlight");
    remainingSpans -= spans.length;
    remainingMilliseconds -= performance.now() - started;
  }
  for (const [index, range] of ranges.entries()) {
    const element = template.content.getElementById(
      `user-content-${prefix}-${index}`,
    );
    if (element === null) continue;
    element.removeAttribute("id");
    element.dataset.mdSourceLine = String(range.from);
    element.dataset.mdSourceEnd = String(range.to);
  }
  for (const [index, line] of previewRows.entries()) {
    const row = template.content.getElementById(
      `user-content-${prefix}-row-${index}`,
    );
    if (row?.tagName !== "TR") continue;
    row.removeAttribute("id");
    row.dataset.mdSourceRow = String(line);
  }
  for (const [index, range] of previewListItems.entries()) {
    const item = template.content.getElementById(
      `user-content-${prefix}-item-${index}`,
    );
    if (item?.tagName !== "LI") continue;
    item.removeAttribute("id");
    item.dataset.mdSourceItem = String(range.from);
    item.dataset.mdSourceItemEnd = String(range.to);
  }
  return template.innerHTML;
}

export async function resolveSafeHtmlImageSources(
  safeHtml: string,
  resolveSource: SafeHtmlImageResolver,
  browserWindow: Window & typeof globalThis = window,
): Promise<string> {
  const template = browserWindow.document.createElement("template");
  template.innerHTML = safeHtml;
  await resolveImageElements(template, resolveSource);
  return template.innerHTML;
}

async function resolveImageElements(
  template: HTMLTemplateElement,
  resolveSource: SafeHtmlImageResolver,
): Promise<void> {
  const images = [
    ...template.content.querySelectorAll<HTMLImageElement>("img[src]"),
  ];

  const resolvedBySource = new Map<string, Promise<string | null>>();
  let resolvedImageCount = 0;
  let resolvedCharacters = 0;
  for (const image of images) {
    const source = image.getAttribute("src") ?? "";
    let pending = resolvedBySource.get(source);
    if (pending === undefined) {
      pending = resolveSource(source);
      resolvedBySource.set(source, pending);
    }
    const resolved = await pending;
    if (resolved === null) continue;
    resolvedImageCount += 1;
    if (resolvedImageCount > maximumResolvedImageCount) {
      throw new Error(`导出内嵌图片超过 ${maximumResolvedImageCount} 张限制`);
    }
    const safeResolved = sanitizeImage(resolved);
    if (safeResolved === null) {
      throw new Error("导出图片解析器返回了不安全地址");
    }
    resolvedCharacters += safeResolved.length;
    if (resolvedCharacters > maximumResolvedImageCharacters) {
      throw new Error("导出图片内嵌数据超过 128 MiB 限制");
    }
    image.setAttribute("src", safeResolved);
  }
}

export async function resolveSafeHtmlMermaidDiagrams(
  safeHtml: string,
  resolveDiagram: SafeHtmlMermaidResolver,
  browserWindow: Window & typeof globalThis = window,
): Promise<string> {
  const template = browserWindow.document.createElement("template");
  template.innerHTML = safeHtml;
  await resolveMermaidElements(
    template,
    resolveDiagram,
    browserWindow,
    () => safeHtml.length <= 4 * 1024 * 1024,
  );
  return template.innerHTML;
}

async function resolveMermaidElements(
  template: HTMLTemplateElement,
  resolveDiagram: SafeHtmlMermaidResolver,
  browserWindow: Window & typeof globalThis,
  canReadPrecedingHtml: () => boolean,
): Promise<void> {
  const diagrams = [
    ...template.content.querySelectorAll<HTMLElement>(
      "pre.md-diagram-mermaid > code.language-mermaid",
    ),
  ];
  if (diagrams.length > maximumResolvedMermaidCount) {
    throw new Error(`Mermaid 图表超过 ${maximumResolvedMermaidCount} 个限制`);
  }
  const includePrecedingHtml = diagrams.length > 0 && canReadPrecedingHtml();

  let resolvedCharacters = 0;
  for (const [index, code] of diagrams.entries()) {
    const precedingHtml = includePrecedingHtml
      ? () => {
          const range = browserWindow.document.createRange();
          range.setStart(template.content, 0);
          range.setEndBefore(code.parentElement!);
          const prefix = browserWindow.document.createElement("div");
          prefix.append(range.cloneContents());
          return prefix.innerHTML;
        }
      : undefined;
    const resolved = await resolveDiagram(
      code.textContent ?? "",
      code.closest("td,th,.md-footnotes") === null,
      precedingHtml,
    );
    const dataUrl = typeof resolved === "string" ? resolved : resolved.dataUrl;
    if (!/^data:image\/svg\+xml;base64,[a-z0-9+/]+=*$/iu.test(dataUrl)) {
      throw new Error("Mermaid 导出渲染器返回了不安全图片地址");
    }
    resolvedCharacters += dataUrl.length;
    if (resolvedCharacters > maximumResolvedMermaidCharacters) {
      throw new Error("Mermaid 导出数据超过 64 MiB 限制");
    }
    const image = browserWindow.document.createElement("img");
    image.className = "md-diagram-image";
    image.alt = "Mermaid 图表";
    image.src = dataUrl;
    const container = browserWindow.document.createElement("div");
    container.className = "md-diagram md-diagram-mermaid";
    container.append(image);
    const parts = typeof resolved === "string" ? [] : resolved.parts;
    if (parts.length > 32) throw new Error("Mermaid 单图分页超过 32 段限制");
    if (parts.length > 1) {
      container.classList.add("md-diagram-paginated");
      image.classList.add("md-diagram-original");
      const pages = browserWindow.document.createElement("div");
      pages.className = "md-diagram-pages";
      for (const [partIndex, part] of parts.entries()) {
        if (
          !/^data:image\/svg\+xml;base64,[a-z0-9+/]+=*$/iu.test(part.dataUrl) ||
          ![part.widthPoints, part.heightPoints].every(
            (value) => Number.isFinite(value) && value > 0 && value < 1_000_000,
          )
        )
          throw new Error("Mermaid 分页渲染器返回了无效图片");
        resolvedCharacters += part.dataUrl.length;
        if (resolvedCharacters > maximumResolvedMermaidCharacters)
          throw new Error("Mermaid 导出数据超过 64 MiB 限制");
        const block = browserWindow.document.createElement("div");
        block.className = "md-diagram-part";
        const caption = browserWindow.document.createElement("p");
        caption.className = "md-diagram-part-caption";
        caption.style.width = `${part.widthPoints / 0.75}px`;
        caption.textContent = `流程图 ${index + 1} · ${partIndex === 0 ? "" : "续 "}${partIndex + 1}/${parts.length}`;
        const paragraph = browserWindow.document.createElement("p");
        paragraph.className = "md-diagram-part-image";
        const fragment = browserWindow.document.createElement("img");
        fragment.className = "md-diagram-image";
        fragment.src = part.dataUrl;
        fragment.alt = `流程图 ${index + 1}，第 ${partIndex + 1}/${parts.length} 段`;
        fragment.setAttribute(
          "width",
          String(Math.round(part.widthPoints / 0.75)),
        );
        paragraph.append(fragment);
        block.append(caption, paragraph);
        pages.append(block);
      }
      container.append(pages);
    }
    code.parentElement?.replaceWith(container);
  }
}

function parseSafeMathMarkup(
  markup: string,
  browserWindow: Window & typeof globalThis,
): HTMLElement {
  const fragment = browserWindow.document.createElement("template");
  fragment.innerHTML = markup;
  const root = fragment.content.firstElementChild;
  if (
    fragment.content.childElementCount !== 1 ||
    !(root instanceof browserWindow.HTMLElement) ||
    root.localName !== "span" ||
    root.getAttribute("class") !== "katex" ||
    root.attributes.length !== 1
  ) {
    throw new Error("KaTeX 导出渲染器返回了无效根节点");
  }
  const math = root.firstElementChild;
  if (
    root.childElementCount !== 1 ||
    math?.namespaceURI !== mathMlNamespace ||
    math.localName !== "math"
  ) {
    throw new Error("KaTeX 导出渲染器未返回 MathML");
  }

  for (const element of [math, ...math.querySelectorAll("*")]) {
    if (
      element.namespaceURI !== mathMlNamespace ||
      element.localName === "annotation-xml" ||
      element.localName === "mglyph"
    ) {
      throw new Error("KaTeX 导出 MathML 包含不安全节点");
    }
    for (const attribute of [...element.attributes]) {
      const name = attribute.name.toLocaleLowerCase();
      if (
        name.startsWith("on") ||
        ["href", "xlink:href", "src", "style"].includes(name)
      ) {
        throw new Error("KaTeX 导出 MathML 包含不安全属性");
      }
    }
  }
  return root;
}

/** Produce standalone MathML from the same validated renderer output as HTML export. */
export function serializeSafeMathMl(
  markup: string,
  browserWindow: Window & typeof globalThis = window,
): string {
  if (markup.length > maximumResolvedMathCharacters)
    throw new Error("MathML 数据超过 32 MiB 限制");
  const root = parseSafeMathMarkup(markup, browserWindow);
  return new browserWindow.XMLSerializer().serializeToString(
    root.firstElementChild!,
  );
}

export async function resolveSafeHtmlMathExpressions(
  safeHtml: string,
  resolveMath: SafeHtmlMathResolver,
  browserWindow: Window & typeof globalThis = window,
): Promise<string> {
  const template = browserWindow.document.createElement("template");
  template.innerHTML = safeHtml;
  await resolveMathElements(template, resolveMath, browserWindow);
  return template.innerHTML;
}

async function resolveMathElements(
  template: HTMLTemplateElement,
  resolveMath: SafeHtmlMathResolver,
  browserWindow: Window & typeof globalThis,
): Promise<void> {
  const expressions = [
    ...template.content.querySelectorAll<HTMLElement>(".md-math > code"),
  ];
  if (expressions.length > maximumResolvedMathCount) {
    throw new Error(`数学公式超过 ${maximumResolvedMathCount} 个限制`);
  }

  let resolvedCharacters = 0;
  for (const code of expressions) {
    const displayMode =
      code.parentElement?.classList.contains("md-math-block") ?? false;
    const markup = await resolveMath(code.textContent ?? "", displayMode);
    resolvedCharacters += markup.length;
    if (resolvedCharacters > maximumResolvedMathCharacters) {
      throw new Error("KaTeX 导出数据超过 32 MiB 限制");
    }
    code.replaceWith(parseSafeMathMarkup(markup, browserWindow));
  }
}

/** Resolve preview resources in their original order using one detached DOM. */
export async function resolveSafeHtmlResources(
  safeHtml: string,
  resolvers: SafeHtmlResourceResolvers,
  browserWindow: Window & typeof globalThis = window,
): Promise<string> {
  const template = browserWindow.document.createElement("template");
  template.innerHTML = safeHtml;
  await resolveMathElements(template, resolvers.math, browserWindow);
  await resolveMermaidElements(
    template,
    resolvers.mermaid,
    browserWindow,
    () => template.innerHTML.length <= 4 * 1024 * 1024,
  );
  await resolveImageElements(template, resolvers.image);
  return template.innerHTML;
}

export function createSafeHtmlDocument({
  body,
  information,
  documentThemeCss,
  printLayout = defaultPrintLayout,
  title,
  theme,
  style = "styled",
  trustedDocumentCss,
}: SafeHtmlDocumentOptions): string {
  const documentTitle = information?.title.trim() ? information.title : title;
  const styled = style === "styled";
  const stylePolicy = styled ? "'unsafe-inline'" : "'none'";
  const customStyles = styled
    ? [
        documentThemeCss === undefined
          ? ""
          : compileDocumentCss(documentThemeCss, "export", "theme"),
        trustedDocumentCss === undefined
          ? ""
          : compileDocumentCss(trustedDocumentCss, "export", "trusted"),
      ]
        .filter((css) => css !== "")
        .join("\n")
    : "";
  const styleElement = styled
    ? `\n  <style>${createExportStyles(printLayout, documentTitle, theme, information)}${customStyles === "" ? "" : `\n${customStyles}`}</style>`
    : "";
  const themeAttribute = styled ? ` data-theme="${theme}"` : "";
  const documentStyleAttribute =
    styled && customStyles !== "" ? ' data-md-document-style="true"' : "";
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${stylePolicy}; img-src 'self' data: https: http:; font-src 'self' data:; connect-src 'none'; media-src 'none'; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'">
  <title>${escapeHtml(documentTitle)}</title>${information ? renderDocumentInformationMeta(information) : ""}${styleElement}
</head>
<body${themeAttribute}${documentStyleAttribute}>
${body}
</body>
</html>
`;
}

export function createStandaloneHtml({
  documentThemeCss,
  printLayout = defaultPrintLayout,
  source,
  title,
  theme,
  style = "styled",
  trustedDocumentCss,
  profile = defaultMarkdownProfile,
  preserveSoftLineBreaks = false,
  preserveConsecutiveSpaces = false,
  documentInformation = "document",
}: StandaloneHtmlOptions): string {
  const information =
    documentInformation === "source"
      ? null
      : readDocumentInformation(source, profile);
  return createSafeHtmlDocument({
    information:
      information?.status === "ready" ? information.information : undefined,
    body: renderMarkdownToSafeHtml(source, window, profile, false, {
      preserveSoftLineBreaks,
      preserveConsecutiveSpaces,
      documentInformation,
    }),
    documentThemeCss,
    printLayout,
    style,
    theme,
    title,
    trustedDocumentCss,
  });
}

export function createHtmlExportName(
  documentName: string,
  style: HtmlExportStyle = "styled",
): string {
  const base = documentName
    .replace(/\.(?:md|markdown|mdown|mkd)$/iu, "")
    .trim();
  return `${base || "未命名"}${style === "unstyled" ? ".unstyled" : ""}.html`;
}

export function createImageExportName(documentName: string): string {
  const base = documentName
    .replace(/\.(?:md|markdown|mdown|mkd)$/iu, "")
    .trim();
  return `${base || "未命名"}.png`;
}

export function createDocxExportName(documentName: string): string {
  const base = documentName
    .replace(/\.(?:md|markdown|mdown|mkd)$/iu, "")
    .trim();
  return `${base || "未命名"}.docx`;
}
