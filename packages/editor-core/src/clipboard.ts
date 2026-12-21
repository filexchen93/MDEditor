import { syntaxTree } from "@codemirror/language";
import { isolateHistory } from "@codemirror/commands";
import {
  Facet,
  Text,
  type EditorState,
  type SelectionRange,
} from "@codemirror/state";
import { EditorView, ViewPlugin } from "@codemirror/view";
import {
  renderMarkdownToSafeHtml,
  sanitizeRenderedMarkdown,
} from "@mdeditor/markdown";
import { editingMarkdownProfile } from "./editing-context.js";
import { createMarkdownLinkPaste } from "./link-editing.js";
import { inlineStyleBoundary } from "./inline-formatting.js";
import { renderSelectionClipboardFragment } from "./selection-clipboard.js";
import { prepareClipboardCopy } from "./clipboard-copy.js";
import { selectedCodeText } from "./code-selection.js";
import { normalizeTableCellInput, serializeGfmTable } from "./table.js";
import {
  createSelectionInputTransaction,
  selectionInputEnabled,
} from "./selection-input.js";

const maximumClipboardCharacters = 2 * 1024 * 1024;

export const copyMarkdownAsPlainText = Facet.define<boolean, boolean>({
  combine: (values) => values[0] ?? false,
});

/** Keep rich HTML independent from the preferred plain-text representation. */
export function selectionClipboardPlainText(
  state: EditorState,
  render: (markdown: string) => string,
): string {
  const { from, to } = state.selection.main;
  const source = state.sliceDoc(from, to);
  if (
    !state.facet(copyMarkdownAsPlainText) ||
    !state.facet(selectionInputEnabled)
  )
    return source;
  const markdown = prepareClipboardCopy(
    state,
    "markdown",
    render,
    (html) => html,
    null,
    true,
  );
  // Ordinary copy retains its selected-source fallback when semantic parsing is unavailable.
  return markdown.status === "ready" ? markdown.text : source;
}

function escapeText(value: string): string {
  return value
    .replace(/([\\`*_[\]<>~])/gu, "\\$1")
    .replace(/(^|\n)([ \t]*)([#>+-]|\d+[.)])(?=\s)/gu, "$1$2\\$3");
}

function safeDestination(value: string | null): string | null {
  const target = value?.trim();
  if (
    !target ||
    [...target].some(
      (character) =>
        character.charCodeAt(0) <= 0x20 || character.charCodeAt(0) === 0x7f,
    ) ||
    (/^[a-z][\w+.-]*:/iu.test(target) && !/^(https?:|mailto:)/iu.test(target))
  )
    return null;
  return target
    .replace(/\\/gu, "%5C")
    .replace(
      /[<>"()]/gu,
      (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
    );
}

/** Parse spreadsheet TSV, including quoted fields with tabs/newlines. */
export function parseClipboardTable(
  text: string,
  allowSingleRow = false,
): string[][] | null {
  return parseDelimitedTable(text, "\t", allowSingleRow);
}

export function parseDelimitedTable(
  text: string,
  delimiter: "\t" | ",",
  allowSingleRow = false,
): string[][] | null {
  if (text.length > maximumClipboardCharacters || !text.includes(delimiter))
    return null;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let closedQuote = false;
  for (let index = 0; index < text.length; index++) {
    const character = text[index]!;
    if (quoted) {
      if (character === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index++;
        } else {
          quoted = false;
          closedQuote = true;
        }
      } else field += character;
    } else if (character === '"' && field === "" && !closedQuote) quoted = true;
    else if (character === delimiter) {
      row.push(field);
      field = "";
      closedQuote = false;
    } else if (character === "\n" || character === "\r") {
      if (character === "\r" && text[index + 1] === "\n") index++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      closedQuote = false;
    } else {
      if (closedQuote) return null;
      field += character;
    }
    if (rows.length > 2000 || row.length > 200) return null;
  }
  if (quoted) return null;
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  const width = rows[0]?.length ?? 0;
  if (
    rows.length < (allowSingleRow ? 1 : 2) ||
    width < 2 ||
    rows.some((values) => values.length !== width)
  )
    return null;
  return rows;
}

export function clipboardTableMarkdown(
  rows: readonly (readonly string[])[],
  literal = false,
): string {
  const escaped = rows.map((row) =>
    row.map((cell) => {
      const escaped = escapeText(cell);
      const value = literal ? escaped.replace(/[&$=]/gu, "\\$&") : escaped;
      return value.replace(/\|/gu, "\\|").replace(/\r\n?|\n/gu, "<br>");
    }),
  );
  return serializeGfmTable({
    header: escaped[0] ?? [],
    alignments: (escaped[0] ?? []).map(() => "default"),
    rows: escaped.slice(1),
  });
}

export interface ClipboardTableCellSpec {
  readonly value: string;
  readonly colSpan?: number;
  readonly rowSpan?: number;
  readonly alignment?: "left" | "center" | "right" | "default";
}

export interface ExpandedClipboardTable {
  readonly header: readonly string[];
  readonly alignments: readonly ("left" | "center" | "right" | "default")[];
  readonly rows: readonly (readonly string[])[];
}

/** Expand HTML table sections (including rowspan/colspan) onto a bounded grid. */
export function expandHtmlTableGrid(
  sections: readonly (readonly (readonly ClipboardTableCellSpec[])[])[],
  maxRows = 2000,
  maxColumns = 200,
): ExpandedClipboardTable | "exceeded" | null {
  const totalRows = sections.reduce(
    (count, section) => count + section.length,
    0,
  );
  if (totalRows === 0) return null;
  if (totalRows > maxRows) return "exceeded";

  const rows: string[][] = Array.from({ length: totalRows }, () => []);
  const occupied: boolean[][] = Array.from({ length: totalRows }, () => []);
  const alignments: ("left" | "center" | "right" | "default")[] = [];
  let rowOffset = 0;
  let width = 0;

  for (const section of sections) {
    for (let localRow = 0; localRow < section.length; localRow += 1) {
      const globalRow = rowOffset + localRow;
      let column = 0;
      for (const cell of section[localRow]!) {
        while (occupied[globalRow]![column]) column += 1;
        const rawColSpan = cell.colSpan ?? 1;
        const colSpan =
          Number.isFinite(rawColSpan) && rawColSpan >= 1
            ? Math.trunc(rawColSpan)
            : 1;
        const rawRowSpan = cell.rowSpan ?? 1;
        const remainingSectionRows = section.length - localRow;
        const rowSpan =
          rawRowSpan === 0
            ? remainingSectionRows
            : Number.isFinite(rawRowSpan) && rawRowSpan >= 1
              ? Math.min(Math.trunc(rawRowSpan), remainingSectionRows)
              : 1;
        if (column + colSpan > maxColumns) return "exceeded";
        const alignment = cell.alignment ?? "default";
        for (let dr = 0; dr < rowSpan; dr += 1) {
          const targetRow = rows[globalRow + dr]!;
          const targetOccupied = occupied[globalRow + dr]!;
          for (let dc = 0; dc < colSpan; dc += 1) {
            const targetColumn = column + dc;
            targetOccupied[targetColumn] = true;
            targetRow[targetColumn] = dr === 0 && dc === 0 ? cell.value : "";
          }
        }
        if (globalRow === 0) {
          for (let dc = 0; dc < colSpan; dc += 1) {
            alignments[column + dc] = alignment;
          }
        }
        column += colSpan;
        if (column > width) width = column;
      }
    }
    rowOffset += section.length;
  }

  if (!width || rows.length > maxRows || width > maxColumns) return null;
  for (const row of rows) {
    for (let column = 0; column < width; column += 1) {
      row[column] ??= "";
    }
  }
  const headerAlignments = Array.from(
    { length: width },
    (_unused, index) => alignments[index] ?? "default",
  );
  return {
    header: rows[0]!,
    alignments: headerAlignments,
    rows: rows.slice(1),
  };
}

/** Convert an inert fragment; never execute pasted HTML or fetch its resources. */
export function htmlClipboardMarkdown(
  html: string,
  document: Document,
): string | null {
  if (!html.trim() || html.length > maximumClipboardCharacters) return null;
  const template = document.createElement("template");
  template.innerHTML = html;
  let visited = 0;
  let structured = false;
  const codeBlocks = new Map<string, string>();
  const codePrefix = `MDCLIP-${crypto.randomUUID()}-`;
  const ignored = new Set([
    "SCRIPT",
    "STYLE",
    "IFRAME",
    "OBJECT",
    "EMBED",
    "SVG",
    "MATH",
    "HEAD",
    "META",
    "LINK",
    "NOSCRIPT",
  ]);
  const block = (value: string) => `\n\n${value.trim()}\n\n`;
  const inline = (value: string) => value.trim().replace(/\n+/gu, " ");
  const convert = (node: Node, depth = 0, insideHighlight = false): string => {
    if (++visited > 20000 || depth > 64)
      throw new Error("Clipboard fragment exceeds conversion budget");
    if (node.nodeType === 3) {
      const text = escapeText(node.textContent?.replace(/\s+/gu, " ") ?? "");
      return text.replace(insideHighlight ? /=/gu : /=(?==)|(?<==)=/gu, "\\=");
    }
    if (node.nodeType !== 1 && node.nodeType !== 11) return "";
    const element = node.nodeType === 1 ? (node as HTMLElement) : null;
    const tag = element?.tagName ?? "";
    if (
      ignored.has(tag) ||
      element?.hidden ||
      element?.getAttribute("aria-hidden") === "true"
    )
      return "";
    const children = () => {
      let text = "";
      for (const child of node.childNodes) {
        const part = convert(
          child,
          depth + 1,
          insideHighlight || tag === "MARK",
        );
        if (text.endsWith("=") && part.startsWith("="))
          text += inlineStyleBoundary;
        text += part;
      }
      return text;
    };
    if (/^H[1-6]$/u.test(tag)) {
      structured = true;
      return block(`${"#".repeat(Number(tag[1]))} ${inline(children())}`);
    }
    if (tag === "BR") return "\n";
    if (tag === "HR") {
      structured = true;
      return block("---");
    }
    if (tag === "PRE") {
      structured = true;
      const code = element!.querySelector("code");
      const content = (code ?? element!).textContent ?? "";
      const fenceLength = Math.max(
        3,
        ...[...content.matchAll(/`+/gu)].map((match) => match[0].length + 1),
      );
      const fence = "`".repeat(fenceLength);
      const language =
        code?.className.match(/(?:^|\s)language-([\w+-]+)/u)?.[1] ?? "";
      const key = `${codePrefix}${codeBlocks.size}`;
      codeBlocks.set(
        key,
        `${fence}${language}\n${content.replace(/\n$/u, "")}\n${fence}`,
      );
      return block(key);
    }
    if (tag === "CODE") {
      structured = true;
      const text = element!.textContent?.replace(/\r\n?|\n/gu, " ") ?? "";
      const fence = "`".repeat(
        Math.max(
          1,
          ...[...text.matchAll(/`+/gu)].map((match) => match[0].length + 1),
        ),
      );
      const pad =
        text.startsWith("`") || text.endsWith("`") || /^ .* $/u.test(text)
          ? " "
          : "";
      return `${fence}${pad}${text}${pad}${fence}`;
    }
    if (tag === "MARK") {
      structured = true;
      const content = inline(children());
      return content && !insideHighlight ? `==${content}==` : content;
    }
    if (tag === "SUP" || tag === "SUB") {
      structured = true;
      const name = tag.toLowerCase();
      const content = inline(children());
      return content ? `<${name}>${content}</${name}>` : "";
    }
    if (["B", "STRONG", "I", "EM", "DEL", "S", "STRIKE"].includes(tag)) {
      structured = true;
      const marker = ["B", "STRONG"].includes(tag)
        ? "**"
        : ["I", "EM"].includes(tag)
          ? "*"
          : "~~";
      const content = inline(children());
      return content ? marker + content + marker : "";
    }
    if (tag === "A") {
      const content = children();
      const destination = safeDestination(element!.getAttribute("href"));
      if (!destination) return content;
      structured = true;
      const title = element!
        .getAttribute("title")
        ?.replace(/\r\n?|\n/gu, " ")
        .replaceAll("\\", "\\\\")
        .replaceAll('"', '\\"');
      return `[${inline(content) || escapeText(destination)}](<${destination}>${title ? ` "${title}"` : ""})`;
    }
    if (tag === "IMG") {
      const alt = escapeText(element!.getAttribute("alt") ?? "图片");
      const destination = safeDestination(element!.getAttribute("src"));
      structured = true;
      return destination ? `![${alt}](<${destination}>)` : alt;
    }
    if (tag === "BLOCKQUOTE") {
      structured = true;
      return block(
        children()
          .trim()
          .split("\n")
          .map((line) => `> ${line}`)
          .join("\n"),
      );
    }
    if (tag === "UL" || tag === "OL") {
      structured = true;
      const start = Number.parseInt(element!.getAttribute("start") ?? "1", 10);
      const items = [...element!.children].filter(
        (child) => child.tagName === "LI",
      );
      return block(
        items
          .map((item, index) => {
            const marker =
              tag === "OL"
                ? `${Number.isFinite(start) ? start + index : index + 1}. `
                : "- ";
            const content = [...item.childNodes]
              .map((child) => convert(child, depth + 1))
              .join("")
              .trim();
            const checkbox = item.querySelector<HTMLInputElement>(
              'input[type="checkbox"]',
            );
            const task = checkbox
              ? `[${checkbox.checked || checkbox.hasAttribute("checked") ? "x" : " "}] `
              : "";
            const lines = (task + content).split("\n");
            return (
              marker +
              lines
                .map((line, lineIndex) =>
                  lineIndex === 0 ? line : " ".repeat(marker.length) + line,
                )
                .join("\n")
            );
          })
          .join("\n"),
      );
    }
    if (tag === "INPUT") return "";
    if (tag === "TABLE") {
      structured = true;
      const table = element as HTMLTableElement;
      const headSections: HTMLTableRowElement[][] = [];
      const bodySections: HTMLTableRowElement[][] = [];
      const footSections: HTMLTableRowElement[][] = [];
      let directRows: HTMLTableRowElement[] = [];
      const flushDirectRows = () => {
        if (directRows.length > 0) {
          bodySections.push(directRows);
          directRows = [];
        }
      };
      for (const child of table.children) {
        if (child.tagName === "TR") {
          directRows.push(child as HTMLTableRowElement);
          continue;
        }
        flushDirectRows();
        if (
          child.tagName === "THEAD" ||
          child.tagName === "TBODY" ||
          child.tagName === "TFOOT"
        ) {
          const sectionRows = [...child.children].filter(
            (row): row is HTMLTableRowElement => row.tagName === "TR",
          );
          if (sectionRows.length === 0) continue;
          if (child.tagName === "THEAD") headSections.push(sectionRows);
          else if (child.tagName === "TFOOT") footSections.push(sectionRows);
          else bodySections.push(sectionRows);
        }
      }
      flushDirectRows();
      const rawSections = [...headSections, ...bodySections, ...footSections];
      const cellSections = rawSections.map((section) =>
        section.map((row) =>
          [...row.children]
            .filter(
              (cell): cell is HTMLTableCellElement =>
                cell.tagName === "TD" || cell.tagName === "TH",
            )
            .map((cell): ClipboardTableCellSpec => {
              const rawColSpan = Number.parseInt(
                cell.getAttribute("colspan") ?? "1",
                10,
              );
              const rawRowSpan = Number.parseInt(
                cell.getAttribute("rowspan") ?? "1",
                10,
              );
              const alignmentAttr = cell.getAttribute("align")?.toLowerCase();
              const alignment =
                alignmentAttr === "left" ||
                alignmentAttr === "center" ||
                alignmentAttr === "right"
                  ? alignmentAttr
                  : "default";
              return {
                value: normalizeTableCellInput(
                  [...cell.childNodes]
                    .map((child) => convert(child, depth + 1))
                    .join("")
                    .trim()
                    .replace(/\n+/gu, "\n"),
                ),
                colSpan: Number.isNaN(rawColSpan) ? 1 : rawColSpan,
                rowSpan: Number.isNaN(rawRowSpan) ? 1 : rawRowSpan,
                alignment,
              };
            }),
        ),
      );
      const expanded = expandHtmlTableGrid(cellSections);
      if (expanded === "exceeded") return block(children());
      if (expanded === null) return "";
      return block(serializeGfmTable(expanded));
    }
    if (["P", "DIV", "SECTION", "ARTICLE", "TR"].includes(tag)) {
      structured = true;
      return block(children());
    }
    return children();
  };
  try {
    let result = convert(template.content)
      .replace(/\n[ \t]+\n/gu, "\n\n")
      .replace(/\n{3,}/gu, "\n\n")
      .trim();
    for (const [key, value] of codeBlocks) {
      result = result.replace(
        new RegExp(`(^[^\\n]*?)${key}`, "mu"),
        (_match: string, indentation: string) =>
          value
            .split("\n")
            .map(
              (line, index) =>
                (index === 0
                  ? indentation
                  : indentation.replace(/(?:[-+*]|\d+[.)]) /gu, (marker) =>
                      " ".repeat(marker.length),
                    )) + line,
            )
            .join("\n"),
      );
    }
    return structured && result ? result : null;
  } catch {
    return null;
  }
}

function insideCode(view: EditorView): boolean {
  let node = syntaxTree(view.state).resolve(view.state.selection.main.head, -1);
  for (;;) {
    if (["FencedCode", "CodeBlock", "InlineCode"].includes(node.name))
      return true;
    if (!node.parent) return false;
    node = node.parent;
  }
}

function copySelection(event: ClipboardEvent, view: EditorView): boolean {
  const { from, to } = view.state.selection.main;
  if (
    from === to ||
    !event.clipboardData ||
    view.state.selection.ranges.length > 1
  )
    return false;
  const source = view.state.sliceDoc(from, to);
  if (source.length > maximumClipboardCharacters) return false;
  const browserWindow = view.dom.ownerDocument.defaultView!;
  const code = selectedCodeText(view.state, maximumClipboardCharacters);
  if (code !== null) {
    const pre = browserWindow.document.createElement("pre");
    const body = browserWindow.document.createElement("code");
    body.textContent = code;
    pre.append(body);
    event.clipboardData.setData("text/plain", code);
    event.clipboardData.setData("application/x-mdeditor-markdown", code);
    event.clipboardData.setData("text/html", pre.outerHTML);
    event.preventDefault();
    return true;
  }
  const render = (markdown: string) =>
    renderMarkdownToSafeHtml(
      markdown,
      browserWindow,
      view.state.facet(editingMarkdownProfile),
    );
  // A whole document already comes from the safe renderer. Sanitizing its
  // output again duplicates temporary DOM trees without a new trust boundary.
  // Partial semantic fragments still need their final safety pass.
  const wholeDocument = from === 0 && to === view.state.doc.length;
  const fragment = wholeDocument
    ? null
    : renderSelectionClipboardFragment(view.state, render);
  const plain = selectionClipboardPlainText(view.state, render);
  event.clipboardData.setData("text/plain", plain);
  event.clipboardData.setData("application/x-mdeditor-markdown", plain);
  event.clipboardData.setData(
    "text/html",
    wholeDocument
      ? render(source).trim()
      : fragment === null
        ? render(source)
        : sanitizeRenderedMarkdown(fragment, browserWindow),
  );
  event.preventDefault();
  return true;
}

export function isPlainPasteShortcut(event: KeyboardEvent): boolean {
  const isV = event.key.toLowerCase() === "v" || event.code === "KeyV";
  if (!isV || !event.shiftKey) return false;
  if (event.ctrlKey && !event.metaKey && !event.altKey) return true;
  if (event.metaKey && !event.ctrlKey) return true;
  return false;
}

export function clipboardLinkPaste(
  state: EditorState,
  data: DataTransfer,
  range?: SelectionRange,
) {
  if (
    data.files.length ||
    data.getData("text/html") ||
    data.getData("application/x-mdeditor-markdown")
  )
    return null;
  return createMarkdownLinkPaste(state, data.getData("text/plain"), range);
}

/** Insert text through the same transaction for a system paste or a shell command. */
export function insertClipboardText(
  view: EditorView,
  value: string,
  converted = false,
): void {
  const text = Text.of(value.replace(/\r\n?/gu, "\n").split("\n"));
  const { state } = view;
  const replacement =
    !view.composing && state.facet(selectionInputEnabled)
      ? createSelectionInputTransaction(
          state,
          state.selection.ranges.map(() => text),
          "paste",
        )
      : null;
  if (replacement) {
    view.dispatch(replacement);
    return;
  }
  const { from, to } = state.selection.main;
  const block = converted && text.lines > 1;
  const prefix =
    block && from > state.doc.lineAt(from).from
      ? Text.of(["", "", ""])
      : Text.empty;
  const suffix =
    block && to < state.doc.lineAt(to).to ? Text.of(["", "", ""]) : Text.empty;
  view.dispatch({
    ...state.replaceSelection(prefix.append(text).append(suffix)),
    annotations: isolateHistory.of("full"),
    userEvent: "input.paste",
    scrollIntoView: true,
  });
}

export const markdownClipboard = ViewPlugin.fromClass(
  class {
    plainPaste = false;
  },
  {
    eventHandlers: {
      keydown(event) {
        this.plainPaste = isPlainPasteShortcut(event);
        return false;
      },
      paste(event, view) {
        const plainPaste = this.plainPaste;
        this.plainPaste = false;
        const data = event.clipboardData;
        if (!data || view.state.readOnly || data.files.length) return false;
        const plain = data.getData("text/plain");
        const html = data.getData("text/html");
        const plainOnly =
          plainPaste ||
          !view.state.facet(selectionInputEnabled) ||
          insideCode(view) ||
          view.state.selection.ranges.length > 1 ||
          (plain !== "" &&
            data
              .getData("application/x-mdeditor-markdown")
              .replace(/\r\n?/gu, "\n") === plain.replace(/\r\n?/gu, "\n"));
        const link =
          plainOnly || view.composing
            ? null
            : clipboardLinkPaste(view.state, data);
        if (link) {
          event.preventDefault();
          view.dispatch(link);
          return true;
        }
        const table = plainOnly ? null : parseClipboardTable(plain);
        // Our own clipboard already contains exact Markdown. Let CodeMirror
        // insert it unchanged instead of converting the accompanying rich HTML.
        const converted = plainOnly
          ? null
          : (htmlClipboardMarkdown(html, view.dom.ownerDocument) ??
            (table ? clipboardTableMarkdown(table) : null));
        const value = converted ?? plain;
        if (!value) return false;
        event.preventDefault();
        insertClipboardText(view, value, converted !== null);
        return true;
      },
      copy(event, view) {
        return copySelection(event, view);
      },
      cut(event, view) {
        if (view.composing || !copySelection(event, view)) return false;
        if (!view.state.readOnly)
          view.dispatch({
            ...view.state.replaceSelection(Text.empty),
            annotations: isolateHistory.of("full"),
            userEvent: "delete.cut",
            scrollIntoView: true,
          });
        return true;
      },
    },
  },
);
