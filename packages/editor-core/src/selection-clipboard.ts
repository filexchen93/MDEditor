import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import { decodeImageAttribute } from "@mdeditor/markdown";
import { protectedMathRanges } from "./editing-context.js";
import { markdownLinkAtPosition } from "./link-editing.js";
import { parseTableRow, serializeGfmTable } from "./table.js";
import { collectContainerLines } from "./container-presentation.js";
import { literalBlockAt } from "./literal-block.js";
import { markdownImageAtPosition } from "./image-editing.js";

type Node = ReturnType<typeof syntaxTree>["topNode"];
const styleTags: Record<string, string> = {
  StrongEmphasis: "strong",
  Emphasis: "em",
  Strikethrough: "del",
  Underline: "u",
  SuperscriptTag: "sup",
  SubscriptTag: "sub",
  Highlight: "mark",
};
function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
const inlineHtml = (html: string) => {
  const value = html.trim();
  const match = /^<p>([\s\S]*)<\/p>$/u.exec(value);
  return match && !/<\/?p(?:>|\s)/u.test(match[1]!) ? match[1]! : value;
};

/** Build selected semantic content; the caller must sanitize the resulting HTML. */
export function renderSelectionClipboardFragment(
  state: EditorState,
  renderMarkdown: (source: string) => string,
  format: "html" | "markdown" | "plain" = "html",
  inlineTable = false,
): string | null {
  const { from, to } = state.selection.main;
  if (from === to || state.selection.ranges.length !== 1) return null;
  if (from === 0 && to === state.doc.length)
    return format === "markdown"
      ? state.sliceDoc(from, to)
      : renderMarkdown(state.doc.sliceString(from, to)).trim();
  const tree = ensureSyntaxTree(state, to, 50);
  if (!tree) return null;
  const math = protectedMathRanges(state, from, to, tree);
  const intersects = (node: { from: number; to: number }) =>
    node.from < to && node.to > from;
  const selected = (start: number, end: number) =>
    state.doc.sliceString(
      Math.max(from, start),
      Math.max(Math.max(from, start), Math.min(to, end)),
    );
  const raw = (start: number, end: number) =>
    format === "markdown"
      ? selected(start, end)
      : escapeHtml(selected(start, end));
  const wrap = (tag: string, content: string, attributes = "") =>
    !content
      ? ""
      : format !== "markdown"
        ? `<${tag}${attributes}>${content}</${tag}>`
        : tag === "u" || tag === "sup" || tag === "sub"
          ? `<${tag}>${content}</${tag}>`
          : ["strong", "em", "del", "mark"].includes(tag)
            ? content.replace(
                /^(\s*)([\s\S]*?)(\s*)$/u,
                (
                  _all: string,
                  leading: string,
                  body: string,
                  trailing: string,
                ) => {
                  const mark =
                    tag === "strong"
                      ? "**"
                      : tag === "em"
                        ? "*"
                        : tag === "del"
                          ? "~~"
                          : "==";
                  return body
                    ? leading + mark + body + mark + trailing
                    : content;
                },
              )
            : tag === "p"
              ? content + "\n\n"
              : /^h[1-6]$/u.test(tag)
                ? "#".repeat(Number(tag[1])) + " " + content + "\n\n"
                : tag === "blockquote"
                  ? content
                      .trim()
                      .split("\n")
                      .map((line) => "> " + line)
                      .join("\n") + "\n\n"
                  : content;
  const literal = (start: number, end: number) => {
    const block = literalBlockAt(state, start, 1, true);
    const prefixes =
      block?.prefixes ??
      new Map(
        collectContainerLines(state, tree, start, end).map((line) => [
          line.from,
          line.prefixTo,
        ]),
      );
    const lines: string[] = [];
    for (
      let number = state.doc.lineAt(start).number;
      number <= state.doc.lineAt(end).number;
      number++
    ) {
      const line = state.doc.line(number);
      const until = Math.max(line.from, Math.min(end, line.to));
      lines.push(
        state.doc.sliceString(
          Math.min(
            until,
            Math.max(start, prefixes.get(line.from) ?? line.from),
          ),
          until,
        ),
      );
    }
    return lines.join("\n");
  };
  let visited = 0;
  const gap = (start: number, end: number) => {
    start = Math.max(from, start);
    end = Math.min(to, end);
    if (start >= end) return "";
    let result = "";
    for (const span of math) {
      if (span.to <= start) continue;
      if (span.from >= end) break;
      result += raw(start, Math.max(start, span.from));
      result +=
        start <= span.from &&
        end >= span.to &&
        from <= span.from &&
        to >= span.to
          ? format === "markdown"
            ? literal(span.from, span.to)
            : inlineHtml(renderMarkdown(literal(span.from, span.to)))
          : raw(Math.max(start, span.from), Math.min(end, span.to));
      start = Math.min(end, span.to);
    }
    return result + raw(start, end);
  };
  const children = (
    node: Node,
    depth: number,
    start = node.from,
    end = node.to,
    gaps = true,
  ): string => {
    let result = "";
    for (let child = node.firstChild; child; child = child.nextSibling) {
      if (child.to <= start || child.from >= end) continue;
      const coveringMath = math.find(
        (span) => child.from >= span.from && child.to <= span.to,
      );
      if (coveringMath) {
        if (!gaps && start <= coveringMath.from) {
          result += wrap("p", gap(coveringMath.from, coveringMath.to));
          start = coveringMath.to;
        }
        continue;
      }
      if (gaps) result += gap(start, child.from);
      result += visit(child, depth + 1);
      start = child.to;
    }
    return result + (gaps ? gap(start, end) : "");
  };
  const visit = (node: Node, depth: number): string => {
    if (!intersects(node)) return "";
    if (++visited > 50000 || depth > 64)
      throw new Error("Selection fragment exceeds traversal budget");
    if (
      format !== "markdown" &&
      node.parent?.name === "Document" &&
      node.name !== "LinkReference" &&
      from <= node.from &&
      to >= node.to
    ) {
      let source = state.doc.sliceString(node.from, node.to);
      let references = false;
      tree.iterate({
        from: node.from,
        to: node.to,
        enter(part) {
          if (
            ["Link", "Image"].includes(part.name) &&
            !part.node.getChild("URL")
          )
            references = true;
        },
      });
      const full = references
        ? ensureSyntaxTree(state, state.doc.length, 50)
        : tree;
      if (full) {
        if (references)
          full.iterate({
            enter(part) {
              if (part.name === "LinkReference") {
                source += "\n\n" + state.doc.sliceString(part.from, part.to);
                return false;
              }
            },
          });
        return renderMarkdown(source).trim();
      }
    }
    const style = styleTags[node.name];
    if (style && node.firstChild && node.lastChild) {
      const content = children(
        node,
        depth,
        node.firstChild.to,
        node.lastChild.from,
      );
      const marker = state.doc.sliceString(
        node.firstChild.from,
        node.firstChild.to,
      );
      if (
        format === "markdown" &&
        content &&
        (marker === "^" || marker === "~")
      )
        return marker + content + marker;
      return wrap(style, content);
    }
    if (node.name === "InlineCode" && node.firstChild && node.lastChild) {
      let start = node.firstChild.to;
      let end = node.lastChild.from;
      const text = state.doc.sliceString(start, end).replaceAll("\n", " ");
      if (text.startsWith(" ") && text.endsWith(" ") && text.trim()) {
        start++;
        end--;
      }
      let value = selected(start, end).replaceAll("\n", " ");
      for (let parent = node.parent; parent; parent = parent.parent)
        if (parent.name === "TableCell") {
          value = value.replaceAll("\\|", "|");
          break;
        }
      if (format === "markdown") {
        const fence = "`".repeat(
          Math.max(
            1,
            ...[...value.matchAll(/`+/gu)].map((match) => match[0].length + 1),
          ),
        );
        const pad =
          value.startsWith("`") || value.endsWith("`") || /^ .* $/u.test(value)
            ? " "
            : "";
        return value ? fence + pad + value + pad + fence : "";
      }
      return wrap("code", escapeHtml(value));
    }
    if (node.name === "Link" || node.name === "Autolink") {
      const target = markdownLinkAtPosition(state, node.from + 1);
      if (!target || target.from !== node.from || target.to !== node.to)
        return raw(node.from, node.to);
      const marks = node.getChildren("LinkMark");
      const opening =
        node.name === "Autolink"
          ? node.from + 1
          : marks.find(
              (mark) => state.doc.sliceString(mark.from, mark.to) === "[",
            )?.to;
      const closing =
        node.name === "Autolink"
          ? node.to - 1
          : marks.find(
              (mark) => state.doc.sliceString(mark.from, mark.to) === "]",
            )?.from;
      if (
        opening === undefined ||
        closing === undefined ||
        to <= opening ||
        from >= closing
      )
        return raw(node.from, node.to);
      const content =
        node.name === "Autolink"
          ? raw(opening, closing)
          : children(node, depth, opening, closing);
      if (format === "markdown") {
        const destination = target.source
          .replaceAll("<", "%3C")
          .replaceAll(">", "%3E");
        const title = target.title
          ?.replaceAll("\\", "\\\\")
          .replaceAll('"', '\\"')
          .replace(/\r\n?|\n/gu, " ");
        return target.source && content
          ? `[${content}](<${destination}>${title ? ` "${title}"` : ""})`
          : content;
      }
      return target.source
        ? wrap(
            "a",
            content,
            ` href="${escapeHtml(target.source)}"${target.title ? ` title="${escapeHtml(target.title)}"` : ""}`,
          )
        : content;
    }
    if (node.name === "Escape" || node.name === "Entity") {
      const source = state.doc.sliceString(node.from, node.to);
      if (format === "markdown") return selected(node.from, node.to);
      return from <= node.from && to >= node.to
        ? escapeHtml(
            node.name === "Escape"
              ? source.slice(1)
              : (decodeImageAttribute(source) ?? source),
          )
        : raw(node.from, node.to);
    }
    if (["FencedCode", "CodeBlock"].includes(node.name)) {
      if (format === "markdown") {
        if (node.name === "FencedCode" && from <= node.from && to >= node.to)
          return literal(node.from, node.to) + "\n\n";
        const parts = node.getChildren("CodeText");
        const code = parts.length
          ? { from: parts[0]!.from, to: parts.at(-1)!.to }
          : null;
        if (!code || !intersects(code)) return raw(node.from, node.to);
        const value = literal(Math.max(from, code.from), Math.min(to, code.to));
        const info = node.getChild("CodeInfo");
        const language = info
          ? state.doc.sliceString(info.from, info.to).trim().split(/\s/u)[0]
          : "";
        const fence = "`".repeat(
          Math.max(
            3,
            ...[...value.matchAll(/`+/gu)].map((match) => match[0].length + 1),
          ),
        );
        return `${fence}${language}\n${value}\n${fence}\n\n`;
      }
      if (node.name === "FencedCode" && from <= node.from && to >= node.to)
        return renderMarkdown(literal(node.from, node.to)).trim();
      const parts = node.getChildren("CodeText");
      const code = parts.length
        ? { from: parts[0]!.from, to: parts.at(-1)!.to }
        : null;
      if (!code || !intersects(code)) return raw(node.from, node.to);
      const info = node.getChild("CodeInfo");
      const language = info
        ? state.doc.sliceString(info.from, info.to).trim().split(/\s/u)[0]
        : "";
      return wrap(
        "pre",
        wrap(
          "code",
          escapeHtml(literal(Math.max(from, code.from), Math.min(to, code.to))),
          language ? ` class="language-${escapeHtml(language)}"` : "",
        ),
      );
    }
    if (node.name === "Table") {
      const rows: { node: Node; cells: readonly Node[] }[] = [];
      for (let row = node.firstChild; row; row = row.nextSibling)
        if (["TableHeader", "TableRow"].includes(row.name))
          rows.push({ node: row, cells: row.getChildren("TableCell") });
      const indices = rows.flatMap((row) =>
        row.cells.flatMap((cell, index) => (intersects(cell) ? [index] : [])),
      );
      if (!indices.length) return raw(node.from, node.to);
      const first = Math.min(...indices),
        last = Math.max(...indices);
      const delimiter = node
        .getChildren("TableDelimiter")
        .find((child) =>
          state.doc.sliceString(child.from, child.to).includes("-"),
        );
      const alignment = delimiter
        ? parseTableRow(state.doc.sliceString(delimiter.from, delimiter.to))
        : [];
      let head = "",
        body = "";
      const markdownRows: string[][] = [];
      for (const row of rows) {
        if (!row.cells.some(intersects)) continue;
        const tag = row.node.name === "TableHeader" ? "th" : "td";
        let content = "";
        const markdownCells: string[] = [];
        for (let index = first; index <= last; index++) {
          const cell = row.cells[index];
          const value =
            cell && intersects(cell) ? children(cell, depth + 2) : "";
          markdownCells.push(value);
          const marker = alignment[index]?.text.trim() ?? "";
          const align =
            marker.startsWith(":") && marker.endsWith(":")
              ? "center"
              : marker.startsWith(":")
                ? "left"
                : marker.endsWith(":")
                  ? "right"
                  : "";
          content += `<${tag}${align ? ` align="${align}"` : ""}>${value}</${tag}>`;
        }
        const value = wrap("tr", content);
        markdownRows.push(markdownCells);
        if (tag === "th") head += value;
        else body += value;
      }
      if (inlineTable && first === last && markdownRows.length === 1)
        return format === "markdown"
          ? markdownRows[0]![0]!
          : wrap("p", markdownRows[0]![0]!);
      if (format === "markdown")
        return (
          serializeGfmTable({
            header: markdownRows[0]!,
            rows: markdownRows.slice(1),
            alignments: Array.from(
              { length: last - first + 1 },
              (_unused, index) => {
                const marker = alignment[first + index]?.text.trim() ?? "";
                return marker.startsWith(":") && marker.endsWith(":")
                  ? "center"
                  : marker.startsWith(":")
                    ? "left"
                    : marker.endsWith(":")
                      ? "right"
                      : "default";
              },
            ),
          }) + "\n\n"
        );
      return wrap("table", wrap("thead", head) + wrap("tbody", body));
    }
    if (node.name === "BulletList" || node.name === "OrderedList") {
      const items = node.getChildren("ListItem");
      const content = items.map((item) => visit(item, depth + 1)).join("");
      if (format === "markdown") return content.trimEnd() + "\n\n";
      const offset = items.findIndex(intersects);
      const mark = items[0]?.getChild("ListMark");
      const start =
        (mark
          ? Number.parseInt(state.doc.sliceString(mark.from, mark.to), 10) || 1
          : 1) + Math.max(0, offset);
      return wrap(
        node.name === "OrderedList" ? "ol" : "ul",
        content,
        node.name === "OrderedList" && start !== 1 ? ` start="${start}"` : "",
      );
    }
    if (node.name === "ListItem") {
      const content = children(node, depth, node.from, node.to, false);
      if (format === "markdown") {
        const mark = node.getChild("ListMark");
        const marker = mark
          ? state.doc.sliceString(mark.from, mark.to) + " "
          : "- ";
        return content.trim()
          ? marker +
              content
                .trim()
                .split("\n")
                .map((line, index) =>
                  index === 0 ? line : " ".repeat(marker.length) + line,
                )
                .join("\n") +
              "\n"
          : "";
      }
      // A tight item has one paragraph; do not flatten multiple paragraphs or nested blocks.
      const only = node.getChildren("Paragraph");
      const tight =
        only.length === 1 &&
        !node.getChild("BulletList") &&
        !node.getChild("OrderedList") &&
        !node.getChild("FencedCode") &&
        !node.getChild("Blockquote");
      return wrap("li", tight ? inlineHtml(content) : content);
    }
    if (node.name === "Task") {
      const marker = node.getChild("TaskMarker");
      const start = marker
        ? marker.to +
          (state.doc.sliceString(marker.to, marker.to + 1) === " " ? 1 : 0)
        : node.from;
      const content = children(node, depth, start);
      if (format === "markdown")
        return content
          ? `[${marker && /[xX]/u.test(state.doc.sliceString(marker.from, marker.to)) ? "x" : " "}] ${content}`
          : "";
      return content
        ? `<input type="checkbox"${marker && /[xX]/u.test(state.doc.sliceString(marker.from, marker.to)) ? " checked" : ""} disabled>${content}`
        : "";
    }
    if (node.name === "Blockquote")
      return wrap(
        "blockquote",
        children(node, depth, node.from, node.to, false),
      );
    if (node.name === "Paragraph") return wrap("p", children(node, depth));
    if (/^(?:ATXHeading[1-6]|SetextHeading[12])$/u.test(node.name)) {
      const marks = node.getChildren("HeaderMark");
      let start = node.from,
        end = node.to;
      for (const mark of marks) {
        if (mark.from === start)
          start =
            mark.to +
            (state.doc.sliceString(mark.to, mark.to + 1) === " " ? 1 : 0);
        else end = Math.min(end, mark.from);
      }
      if (node.name.startsWith("Setext")) end = Math.max(start, end - 1);
      return wrap(`h${node.name.slice(-1)}`, children(node, depth, start, end));
    }
    if (
      ["HTMLBlock", "HTMLTag", "Image", "HorizontalRule"].includes(node.name)
    ) {
      if (from > node.from || to < node.to) return raw(node.from, node.to);
      let source = state.doc.sliceString(node.from, node.to);
      if (format === "markdown") {
        if (node.name === "Image" && !node.getChild("URL")) {
          const target = markdownImageAtPosition(state, node.from + 1);
          if (target?.source) {
            const alt = target.alt.replace(/([\\[\]])/gu, "\\$1");
            const destination = target.source
              .replaceAll("<", "%3C")
              .replaceAll(">", "%3E");
            const title = target.title
              ?.replaceAll("\\", "\\\\")
              .replaceAll('"', '\\"');
            return `![${alt}](<${destination}>${title ? ` "${title}"` : ""})`;
          }
        }
        return (
          source +
          (node.name === "HTMLBlock" || node.name === "HorizontalRule"
            ? "\n\n"
            : "")
        );
      }
      if (node.name === "Image" && !node.getChild("URL")) {
        const full = ensureSyntaxTree(state, state.doc.length, 50);
        if (!full) throw new Error("Image references are not parsed yet");
        full.iterate({
          enter(part) {
            if (part.name === "LinkReference") {
              source += "\n\n" + state.doc.sliceString(part.from, part.to);
              return false;
            }
          },
        });
      }
      return node.name === "HTMLBlock" || node.name === "HorizontalRule"
        ? renderMarkdown(source).trim()
        : inlineHtml(renderMarkdown(source));
    }
    if (node.name === "HardBreak")
      return format === "markdown" ? "  \n" : "<br>";
    if (
      node.name === "LinkReference" ||
      (format === "plain" && node.name === "FrontMatter") ||
      /(?:Mark|TableDelimiter|CodeInfo)$/u.test(node.name)
    )
      return "";
    if (node.name === "Document")
      return children(node, depth, node.from, node.to, false);
    return children(node, depth);
  };
  try {
    const result = visit(tree.topNode, 0);
    return format === "markdown"
      ? result.trimEnd() || raw(from, to)
      : result || (format === "plain" ? "" : `<p>${raw(from, to)}</p>`);
  } catch {
    return null;
  }
}
