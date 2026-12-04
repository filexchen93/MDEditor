const supportedEmbeddedImage =
  /^data:image\/(?:avif|gif|jpeg|png|svg\+xml|webp);base64,[a-z0-9+/]+=*$/iu;

/** Annotate only the DOCX copy, after shared HTML sanitization has finished. */
function prepareNativeFootnotes(parsed: Document) {
  const definitions = new Map<
    string,
    { note: Element; container: Element }[]
  >();
  for (const container of parsed.body.querySelectorAll(
    "section.md-footnotes",
  )) {
    for (const note of container.querySelectorAll(":scope > ol > li[id]")) {
      if (!/^(?:user-content-)*md-footnote-(?!ref-)/u.test(note.id)) continue;
      const entries = definitions.get(note.id) ?? [];
      entries.push({ note, container });
      definitions.set(note.id, entries);
    }
  }
  const used = new Set<Element>();
  for (const reference of parsed.body.querySelectorAll(
    "sup.md-footnote-ref[id] > a[href]",
  )) {
    const href = reference.getAttribute("href") ?? "";
    if (!href.startsWith("#")) continue;
    const matches = definitions.get(href.slice(1));
    if (!matches?.length) continue;
    if (matches.length !== 1)
      throw new Error("DOCX 脚注定义存在重复标识，未导出不确定的引用");
    reference.setAttribute("role", "doc-noteref");
    used.add(matches[0]!.container);
  }
  for (const container of used) {
    container.setAttribute("role", "doc-endnotes");
    for (const backlink of container.querySelectorAll(
      "a.md-footnote-backref[href]",
    )) {
      if (backlink.getAttribute("href")?.startsWith("#"))
        backlink.setAttribute("role", "doc-backlink");
    }
  }
}

function prepareNativeCover(parsed: Document) {
  const styles = [
    ["md-document-cover-title", "Title"],
    ["md-document-cover-subtitle", "Subtitle"],
    ["md-document-cover-authors", "Author"],
    ["md-document-cover-date", "Date"],
  ] as const;
  for (const cover of parsed.body.querySelectorAll(
    "section.md-document-cover",
  )) {
    for (const [className, style] of styles) {
      for (const field of cover.querySelectorAll(`:scope > .${className}`)) {
        // Pandoc retains custom styles on Divs. Keep the content as plain text;
        // the bundled filter inserts the page boundary after this cover only.
        const wrapper = parsed.createElement("div");
        wrapper.setAttribute("data-custom-style", style);
        const paragraph = parsed.createElement("p");
        const lines = (field.textContent ?? "").split(/\r?\n/u);
        for (const [index, line] of lines.entries()) {
          if (index > 0) paragraph.append(parsed.createElement("br"));
          paragraph.append(parsed.createTextNode(line));
        }
        wrapper.append(paragraph);
        field.replaceWith(wrapper);
      }
    }
  }
}

export function prepareSafeHtmlForDocx(html: string): Uint8Array {
  const parsed = new DOMParser().parseFromString(html, "text/html");
  if (parsed.querySelector("script, iframe, object, embed") !== null) {
    throw new Error("DOCX 导出正文包含不安全元素");
  }
  for (const pages of parsed.body.querySelectorAll(
    ".md-diagram-paginated > .md-diagram-pages",
  )) {
    pages.parentElement
      ?.querySelector(":scope > .md-diagram-original")
      ?.remove();
    for (const caption of pages.querySelectorAll(".md-diagram-part-caption")) {
      const wrapper = parsed.createElement("div");
      wrapper.setAttribute("data-md-diagram-caption", "true");
      const paragraph = parsed.createElement("p");
      paragraph.textContent = caption.textContent;
      wrapper.append(paragraph);
      caption.replaceWith(wrapper);
    }
  }
  for (const [index, image] of [
    ...parsed.body.querySelectorAll("img"),
  ].entries()) {
    const source = image.getAttribute("src")?.trim() ?? "";
    if (!supportedEmbeddedImage.test(source)) {
      throw new Error(
        `DOCX 导出不读取本地或远程图片：第 ${index + 1} 张图片${image.alt ? `（${image.alt.slice(0, 120)}）` : ""}，请先使用工作区本地图片完成安全内嵌`,
      );
    }
  }
  prepareNativeFootnotes(parsed);
  prepareNativeCover(parsed);
  // Pandoc's HTML reader collapses inline code whitespace before creating its
  // Code node. The bundled text-only filter restores the literal string from
  // this DOCX-only copy; browser HTML and copied code keep their original text.
  for (const code of parsed.body.querySelectorAll("code")) {
    if (code.closest("pre,math,.md-math,.md-diagram-mermaid")) continue;
    code.setAttribute("data-md-code-text", code.textContent ?? "");
  }
  // Word properties travel separately. Pandoc would turn head title/author/date
  // into visible paragraphs even when this document has not opted into a cover.
  for (const metadata of parsed.head.querySelectorAll("title,meta[name]"))
    metadata.remove();
  for (const style of parsed.querySelectorAll("style")) style.remove();
  return new TextEncoder().encode(
    `<!doctype html>\n${parsed.documentElement.outerHTML}`,
  );
}
