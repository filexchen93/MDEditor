const paragraphTags = new Set([
  "blockquote",
  "details",
  "div",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "hr",
  "nav",
  "ol",
  "p",
  "section",
  "ul",
]);

function tsvCell(text: string): string {
  return /[\t\n\r"]/u.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** Project a sanitized, detached fragment without layout or resource loading. */
export function plainTextFromFragment(root: Node, depth = 0): string {
  const parts: string[] = [];
  let boundary = 0;
  let space = false;
  let trailingBreaks = 0;

  function separate(lines: number) {
    boundary = Math.max(boundary, lines);
    space = false;
  }

  function append(value: string) {
    if (!value) return;
    if (parts.length > 0) {
      if (boundary > trailingBreaks) {
        parts.push("\n".repeat(boundary - trailingBreaks));
        trailingBreaks = boundary;
      } else if (boundary === 0 && space && trailingBreaks === 0) {
        parts.push(" ");
      }
    }
    parts.push(value);
    boundary = 0;
    space = false;
    trailingBreaks =
      value === "\n"
        ? Math.min(2, trailingBreaks + 1)
        : value.endsWith("\n\n")
          ? 2
          : Number(value.endsWith("\n"));
  }

  function text(raw: string) {
    const value = raw.replace(/[ \t\r\n\f]+/gu, " ");
    if (value.startsWith(" ")) space = true;
    append(value.replace(/^ | $/gu, ""));
    if (value.endsWith(" ")) space = true;
  }

  function visit(node: Node, level: number) {
    if (level > 64)
      throw new Error("Plain text clipboard nesting exceeds limit");
    if (node.nodeType === Node.TEXT_NODE) {
      text(node.nodeValue ?? "");
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const element = node as Element;
    const tag = element.localName;
    if (element.classList.contains("md-footnote-backref")) return;
    if (tag === "table") {
      separate(2);
      append(
        Array.from((element as HTMLTableElement).rows, (row) =>
          Array.from(row.cells, (cell) =>
            tsvCell(plainTextFromFragment(cell, level + 3)),
          ).join("\t"),
        ).join("\n"),
      );
      separate(2);
      return;
    }
    if (tag === "pre" || tag === "code") {
      if (tag === "pre") separate(2);
      append(element.textContent ?? "");
      if (tag === "pre") separate(2);
      return;
    }
    if (tag === "br") {
      space = false;
      append("\n");
      return;
    }
    if (tag === "img") {
      text(element.getAttribute("alt") ?? "");
      return;
    }
    if (tag === "input") {
      text(element.hasAttribute("checked") ? "☑ " : "☐ ");
      return;
    }
    const lines = paragraphTags.has(tag)
      ? 2
      : tag === "li" || tag === "summary"
        ? 1
        : 0;
    if (lines) separate(lines);
    for (const child of element.childNodes) visit(child, level + 1);
    if (lines) separate(lines);
  }

  for (const child of root.childNodes) visit(child, depth);
  return parts.join("");
}
