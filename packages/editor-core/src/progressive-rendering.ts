import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import type { SyntaxNode } from "@lezer/common";
import { readContainerSource } from "./container-source.js";
import { isCodeFenceRange, requestCodeFenceInfo } from "./code-language.js";
import {
  StateEffect,
  StateField,
  type EditorState,
  type Extension,
  type Range,
} from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  WidgetType,
  type ViewUpdate,
} from "@codemirror/view";
import {
  collectMarkdownExtensionRanges,
  defaultMarkdownProfile,
  renderMarkdownToSafeHtml,
  renderDocumentInformationSummary,
  sanitizeRenderedMarkdown,
  type MarkdownExtensionRange,
  type MarkdownProfile,
  type ImagePresentation,
} from "@mdeditor/markdown";
import {
  codeTextAtRange,
  createCodeCopyButton,
  installPreviewCodeCopy,
} from "./code-copy.js";
import {
  isTableCellEditing,
  focusPreviewCell,
  previewCellState,
  TablePreviewWidget,
} from "./table-preview.js";
import { installSourceActivation } from "./preview-activation.js";
import {
  pointerSelectionRendering,
  selectionForRendering,
} from "./pointer-selection-rendering.js";
import { writingParagraphBreaks } from "./block-editing.js";
import {
  selectionDeletion,
  selectionInput,
  selectionInputEnabled,
  selectionTyping,
} from "./selection-input.js";
import { htmlImageAtRange, markdownImageAtPosition } from "./image-editing.js";
import {
  inlineStyleBoundary,
  isInlineStyleBoundary,
} from "./inline-formatting.js";
import {
  collectContainerLines,
  type ContainerLine,
} from "./container-presentation.js";
import { lineContentStart } from "./container-prefix.js";
import { navigateMarkdownFootnote } from "./footnote-navigation.js";
import { isFootnoteLiteralContext } from "./footnote-markers.js";
import {
  readMarkdownFootnotes,
  footnoteIdentifierKey,
} from "./footnote-editing.js";

export type EditorMode = "source" | "hybrid";
export type ComplexBlockKind = "katex" | "mermaid";

export interface ComplexRenderContext {
  readonly container: HTMLElement;
  readonly source: string;
  readonly signal: AbortSignal;
  readonly displayMode?: boolean;
}

export type ComplexBlockRenderer = (
  context: ComplexRenderContext,
) => void | Promise<void>;

export type ComplexBlockRenderers = Readonly<
  Partial<Record<ComplexBlockKind, ComplexBlockRenderer>>
>;
export type ImageSourceResolver = (source: string) => Promise<string | null>;

export type ProgressiveDecorationKind =
  | "heading-1"
  | "heading-2"
  | "heading-3"
  | "heading-4"
  | "heading-5"
  | "heading-6"
  | "emphasis"
  | "strong"
  | "paragraph-gap"
  | "strikethrough"
  | "underline"
  | "superscript"
  | "subscript"
  | "highlight"
  | "link"
  | "quote-line"
  | "list-line"
  | "container-line"
  | "table-line"
  | "table-preview"
  | "horizontal-rule"
  | "task"
  | "code"
  | "code-block-line"
  | "code-info"
  | "code-copy"
  | "syntax"
  | "style-boundary"
  | "image"
  | "complex-block"
  | "complex-inline"
  | "extension-preview"
  | "html-preview";

export interface ProgressiveDecorationSpec {
  readonly kind: ProgressiveDecorationKind;
  readonly from: number;
  readonly to: number;
  readonly editableFrom?: number;
  readonly image?: {
    readonly alt: string;
    readonly source: string | null;
    readonly markdown: string;
    readonly presentation?: ImagePresentation;
  };
  readonly checked?: boolean;
  readonly container?: ContainerLine;
  readonly codeCopy?: {
    readonly from: number;
    readonly to: number;
    readonly block: boolean;
  };
  readonly codeBlock?: {
    readonly first: boolean;
    readonly last: boolean;
    readonly number?: number;
    readonly digits?: number;
  };
  readonly complex?: {
    readonly kind: ComplexBlockKind;
    readonly source: string;
    readonly markdown: string;
  };
  readonly syntax?: {
    readonly source: string;
    readonly ownerFrom: number;
    readonly ownerTo: number;
    readonly previewText?: string;
  };
  readonly table?: {
    readonly source: string;
  };
  readonly horizontalRule?: {
    readonly source: string;
  };
  readonly extension?: MarkdownExtensionRange;
  readonly html?: { readonly source: string; readonly block: boolean };
}

const previewableHtmlTags = new Set([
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
  "kbd",
  "li",
  "ol",
  "p",
  "pre",
  "s",
  "section",
  "span",
  "strike",
  "strong",
  "sub",
  "summary",
  "sup",
  "u",
  "table",
  "tbody",
  "td",
  "th",
  "thead",
  "tr",
  "ul",
]);
const inlineHtmlTags = new Set([
  "a",
  "abbr",
  "b",
  "br",
  "code",
  "del",
  "em",
  "i",
  "kbd",
  "s",
  "span",
  "strike",
  "strong",
  "sub",
  "sup",
]);
const voidHtmlTags = new Set(["br", "hr"]);

function htmlTag(
  source: string,
): { name: string; closing: boolean; void: boolean } | null {
  const match = /^<\s*(\/?)\s*([a-z][a-z0-9-]*)\b[^>]*>$/iu.exec(source);
  if (match === null) return null;
  const name = match[2]!.toLowerCase();
  return {
    name,
    closing: match[1] === "/",
    void: voidHtmlTags.has(name) || /\/\s*>$/u.test(source),
  };
}

function isPotentiallyPreviewableHtml(source: string): boolean {
  if (source.length > 16_384 || /<\s*(?:!|\?)/u.test(source)) return false;
  if (/\b(?:on[a-z]+|style|src|srcset)\s*=/iu.test(source)) return false;
  const tags = [...source.matchAll(/<\s*\/?\s*[a-z][a-z0-9-]*\b[^>]*>/giu)];
  return (
    tags.length > 0 &&
    tags.every(([tag]) => {
      const parsed = htmlTag(tag);
      return parsed !== null && previewableHtmlTags.has(parsed.name);
    })
  );
}

const headingNames = new Map<string, ProgressiveDecorationKind>([
  ["ATXHeading1", "heading-1"],
  ["ATXHeading2", "heading-2"],
  ["ATXHeading3", "heading-3"],
  ["ATXHeading4", "heading-4"],
  ["ATXHeading5", "heading-5"],
  ["ATXHeading6", "heading-6"],
  ["SetextHeading1", "heading-1"],
  ["SetextHeading2", "heading-2"],
]);

const syntaxNodeNames = new Set([
  "CodeMark",
  "EmphasisMark",
  "HeaderMark",
  "ImageMark",
  "LinkMark",
  "ListMark",
  "QuoteMark",
  "StrikethroughMark",
  "UnderlineMark",
  "SuperscriptTagMark",
  "SubscriptTagMark",
  "HighlightMark",
]);

const syntaxOwnerNames = new Set([
  ...headingNames.keys(),
  "Blockquote",
  "BulletList",
  "OrderedList",
  "ListItem",
  "Emphasis",
  "StrongEmphasis",
  "Strikethrough",
  "Underline",
  "SuperscriptTag",
  "SubscriptTag",
  "Highlight",
  "Link",
  "Autolink",
  "Image",
  "InlineCode",
  "FencedCode",
]);

function syntaxOwner(node: {
  readonly from: number;
  readonly to: number;
  readonly name: string;
  readonly parent: typeof node | null;
}) {
  let candidate = node.parent;
  while (candidate !== null && !syntaxOwnerNames.has(candidate.name)) {
    candidate = candidate.parent;
  }
  return candidate;
}

function syntaxPreviewText(nodeName: string, source: string) {
  if (nodeName !== "ListMark") return undefined;
  return /^[-+*]$/u.test(source) ? "•" : source;
}

function addBlockLines(
  state: EditorState,
  specs: ProgressiveDecorationSpec[],
  seen: Set<string>,
  kind: "quote-line" | "list-line" | "table-line",
  from: number,
  to: number,
) {
  let line = state.doc.lineAt(from);
  const finalLine = state.doc.lineAt(Math.max(from, to - 1)).number;

  while (line.number <= finalLine) {
    const key = `${kind}:${line.from}`;
    if (!seen.has(key)) {
      seen.add(key);
      specs.push({ kind, from: line.from, to: line.from });
    }
    if (line.number === state.doc.lines) break;
    line = state.doc.line(line.number + 1);
  }
}

function imageDetails(
  state: EditorState,
  from: number,
  to: number,
  urlFrom: number | undefined,
  urlTo: number | undefined,
) {
  const markdown = state.sliceDoc(from, to);
  const target = markdownImageAtPosition(state, from + 2);
  const source =
    urlFrom === undefined || urlTo === undefined
      ? sanitizeImageSource(target?.source ?? "")
      : sanitizeImageSource(state.sliceDoc(urlFrom, urlTo));

  return {
    alt: target?.alt ?? "",
    source,
    markdown,
  };
}

function complexBlockDetails(
  state: EditorState,
  node: Parameters<
    Parameters<ReturnType<typeof syntaxTree>["iterate"]>[0]["enter"]
  >[0],
  profile: MarkdownProfile,
) {
  const info = node.node.getChild("CodeInfo");
  const code = node.node.getChild("CodeText");
  if (info === null || code === null) return null;
  const language = state
    .sliceDoc(info.from, info.to)
    .trim()
    .toLocaleLowerCase();
  const kind: ComplexBlockKind | null =
    language === "mermaid"
      ? "mermaid"
      : language === "katex" || language === "math" || language === "latex"
        ? "katex"
        : null;
  return kind === null ||
    (kind === "mermaid"
      ? !profile.features.mermaid
      : !profile.features.blockMath)
    ? null
    : {
        kind,
        source:
          codeTextAtRange(state, node.from, node.to) ??
          state.sliceDoc(code.from, code.to),
        markdown: state.sliceDoc(node.from, node.to),
      };
}

/**
 * Classifies Markdown syntax directly from Lezer's incrementally maintained
 * tree. The returned ranges are disposable view data and never become a
 * source of document text.
 */
export function collectProgressiveDecorations(
  state: EditorState,
  from = 0,
  to = state.doc.length,
  profile: MarkdownProfile = defaultMarkdownProfile,
): readonly ProgressiveDecorationSpec[] {
  const specs: ProgressiveDecorationSpec[] = [];
  const literalSyntax: ProgressiveDecorationSpec[] = [];
  const mathSensitiveMarks: ProgressiveDecorationSpec[] = [];
  const seenBlockLines = new Set<string>();
  const addLiteralSyntax = (
    nodeFrom: number,
    nodeTo: number,
    ownerFrom: number,
    ownerTo: number,
  ) => {
    let line = state.doc.lineAt(Math.max(from, nodeFrom));
    const end = Math.min(to, nodeTo);
    while (line.from < end) {
      const start = Math.max(from, nodeFrom, line.from);
      const stop = Math.min(end, line.to);
      if (start < stop)
        literalSyntax.push({
          kind: "syntax",
          from: start,
          to: stop,
          syntax: {
            source: state.sliceDoc(start, stop),
            ownerFrom,
            ownerTo,
          },
        });
      if (line.to >= end || line.number === state.doc.lines) break;
      line = state.doc.line(line.number + 1);
    }
  };
  const addVisibleMark = (
    kind: ProgressiveDecorationKind,
    nodeFrom: number,
    nodeTo: number,
  ) => {
    const visibleFrom = Math.max(from, nodeFrom);
    const visibleTo = Math.min(to, nodeTo);
    if (visibleFrom < visibleTo) {
      (kind === "highlight" || kind === "superscript" || kind === "subscript"
        ? mathSensitiveMarks
        : specs
      ).push({
        kind,
        from: visibleFrom,
        to: visibleTo,
      });
    }
  };
  const addCodeBlock = (node: SyntaxNode) => {
    const { from: nodeFrom, to: nodeTo } = node;
    const firstLine = state.doc.lineAt(nodeFrom).number;
    const lastLine = state.doc.lineAt(Math.max(nodeFrom, nodeTo - 1)).number;
    const opener =
      node.name === "FencedCode" ? node.getChild("CodeMark") : null;
    const closer = node.lastChild;
    const closed =
      opener !== null &&
      closer?.name === "CodeMark" &&
      closer.from > opener.from;
    const firstCodeLine = opener ? firstLine + 1 : firstLine;
    const lastCodeLine = closed ? lastLine - 1 : lastLine;
    const digits = String(Math.max(1, lastCodeLine - firstCodeLine + 1)).length;
    const visibleFirst = state.doc.lineAt(Math.max(from, nodeFrom)).number;
    const visibleLast = state.doc.lineAt(
      Math.max(Math.max(from, nodeFrom), Math.min(to, nodeTo) - 1),
    ).number;
    for (let number = visibleFirst; number <= visibleLast; number += 1) {
      const line = state.doc.line(number);
      const key = `code-block-line:${line.from}`;
      if (seenBlockLines.has(key)) continue;
      seenBlockLines.add(key);
      specs.push({
        kind: "code-block-line",
        from: line.from,
        to: line.from,
        codeBlock: {
          first: number === firstLine,
          last: number === lastLine,
          ...(number >= firstCodeLine && number <= lastCodeLine
            ? { number: number - firstCodeLine + 1, digits }
            : {}),
        },
      });
      if (number === firstLine)
        specs.push({
          kind: "code-copy",
          from: nodeFrom,
          to: nodeFrom,
          codeCopy: { from: nodeFrom, to: nodeTo, block: true },
        });
    }
  };

  const tree = ensureSyntaxTree(state, to, 50) ?? syntaxTree(state);
  specs.push(
    ...collectContainerLines(state, tree, from, to).map((container) => ({
      kind: "container-line" as const,
      from: container.from,
      to: container.from,
      container,
    })),
  );
  tree.iterate({
    from,
    to,
    enter(node) {
      const headingKind = headingNames.get(node.name);
      if (headingKind !== undefined) {
        addVisibleMark(headingKind, node.from, node.to);
        return;
      }

      switch (node.name) {
        case "Paragraph": {
          const previous = node.node.prevSibling;
          if (previous?.name === "Paragraph") {
            const preceding = state.doc.lineAt(previous.to);
            const current = state.doc.lineAt(node.from);
            if (current.number === preceding.number + 2) {
              const gap = state.doc.line(preceding.number + 1);
              if (gap.from >= from && gap.from <= to && !gap.text.trim())
                specs.push({
                  kind: "paragraph-gap",
                  from: gap.from,
                  to: gap.to,
                });
            }
          }
          const openings: { name: string; from: number }[] = [];
          for (const tagNode of node.node.getChildren("HTMLTag")) {
            const tag = htmlTag(state.sliceDoc(tagNode.from, tagNode.to));
            if (tag === null || !inlineHtmlTags.has(tag.name)) {
              openings.length = 0;
              continue;
            }
            if (tag.void && !tag.closing) {
              const source = state.sliceDoc(tagNode.from, tagNode.to);
              if (isPotentiallyPreviewableHtml(source)) {
                specs.push({
                  kind: "html-preview",
                  from: tagNode.from,
                  to: tagNode.to,
                  html: { source, block: false },
                });
              }
            } else if (!tag.closing) {
              openings.push({ name: tag.name, from: tagNode.from });
            } else {
              const opening = openings.pop();
              if (opening?.name !== tag.name) {
                openings.length = 0;
                continue;
              }
              if (
                openings.length === 0 &&
                opening.from >= from &&
                tagNode.to <= to
              ) {
                const source = state.sliceDoc(opening.from, tagNode.to);
                if (isPotentiallyPreviewableHtml(source)) {
                  specs.push({
                    kind: "html-preview",
                    from: opening.from,
                    to: tagNode.to,
                    html: { source, block: false },
                  });
                }
              }
            }
          }
          break;
        }
        case "HTMLTag":
        case "HTMLBlock": {
          const image = htmlImageAtRange(state, node.from, node.to);
          if (image && image.from >= from && image.to <= to) {
            specs.push({
              kind: "image",
              from: image.from,
              to: image.to,
              image: {
                source: sanitizeImageSource(image.source ?? ""),
                alt: image.alt,
                markdown: image.markdown,
                presentation: image.presentation,
              },
            });
            return false;
          }
          if (node.name === "HTMLTag") break;
          if (node.from >= from && node.to <= to) {
            const source = state.sliceDoc(node.from, node.to);
            if (
              !/\bpage-break\b/u.test(source) &&
              isPotentiallyPreviewableHtml(source)
            ) {
              specs.push({
                kind: "html-preview",
                from: node.from,
                to: node.to,
                html: { source, block: true },
              });
            }
          }
          break;
        }
        case "Emphasis":
          addVisibleMark("emphasis", node.from, node.to);
          break;
        case "StrongEmphasis":
          addVisibleMark("strong", node.from, node.to);
          break;
        case "Strikethrough":
          addVisibleMark("strikethrough", node.from, node.to);
          break;
        case "Underline":
          addVisibleMark("underline", node.from, node.to);
          break;
        case "SuperscriptTag":
          addVisibleMark("superscript", node.from, node.to);
          break;
        case "SubscriptTag":
          addVisibleMark("subscript", node.from, node.to);
          break;
        case "Highlight":
          addVisibleMark("highlight", node.from, node.to);
          break;
        case "HighlightMark":
        case "SuperscriptTagMark":
        case "SubscriptTagMark": {
          const owner = node.node.parent!;
          addLiteralSyntax(node.from, node.to, owner.from, owner.to);
          break;
        }
        case "Link":
        case "Autolink":
          addVisibleMark("link", node.from, node.to);
          break;
        case "Blockquote":
          addBlockLines(
            state,
            specs,
            seenBlockLines,
            "quote-line",
            Math.max(from, node.from),
            Math.min(to, node.to),
          );
          break;
        case "BulletList":
        case "OrderedList":
          addBlockLines(
            state,
            specs,
            seenBlockLines,
            "list-line",
            Math.max(from, node.from),
            Math.min(to, node.to),
          );
          break;
        case "Table":
          // A table is one editable preview even when only some source rows
          // intersect the viewport. Clipping its owner hides long tables.
          if (node.from < to && node.to > from) {
            specs.push({
              kind: "table-preview",
              from: node.from,
              to: node.to,
              table: { source: state.sliceDoc(node.from, node.to) },
            });
          }
          addBlockLines(
            state,
            specs,
            seenBlockLines,
            "table-line",
            Math.max(from, node.from),
            Math.min(to, node.to),
          );
          break;
        case "HorizontalRule":
          if (node.from >= from && node.to <= to) {
            specs.push({
              kind: "horizontal-rule",
              from: node.from,
              to: node.to,
              horizontalRule: { source: state.sliceDoc(node.from, node.to) },
            });
          }
          break;
        case "TaskMarker":
          if (node.from >= from && node.to <= to) {
            specs.push({
              kind: "task",
              from: node.from,
              to: node.to,
              checked: /[xX]/u.test(state.sliceDoc(node.from, node.to)),
            });
          }
          break;
        case "FencedCode": {
          const complex = complexBlockDetails(state, node, profile);
          if (complex !== null && node.to <= to) {
            specs.push({
              kind: "complex-block",
              from: node.from,
              to: node.to,
              complex,
              editableFrom: readContainerSource(state, tree, node.from, node.to)
                .rows[1]?.from,
            });
          }
          addCodeBlock(node.node);
          break;
        }
        case "CodeBlock":
          addCodeBlock(node.node);
          break;
        case "InlineCode":
          addVisibleMark("code", node.from, node.to);
          if (node.to >= from && node.to <= to)
            specs.push({
              kind: "code-copy",
              from: node.to,
              to: node.to,
              codeCopy: { from: node.from, to: node.to, block: false },
            });
          break;
        case "CodeInfo":
          addVisibleMark("code-info", node.from, node.to);
          break;
        case "Image": {
          if (node.to < from || node.to > to) break;
          const url = node.node.getChild("URL");
          specs.push({
            kind: "image",
            from: node.from,
            to: node.to,
            image: imageDetails(state, node.from, node.to, url?.from, url?.to),
          });
          break;
        }
        case "Escape":
          addLiteralSyntax(node.from, node.from + 1, node.from, node.to);
          break;
        case "LinkTitle": {
          const owner = syntaxOwner(node.node);
          if (owner?.name !== "Link" && owner?.name !== "Image") break;
          const previous = node.node.prevSibling;
          addLiteralSyntax(
            previous?.name === "URL" ? previous.to : node.from,
            node.to,
            owner.from,
            owner.to,
          );
          break;
        }
        case "URL": {
          const owner = syntaxOwner(node.node);
          if (owner?.name !== "Link" && owner?.name !== "Image") break;
          const visibleFrom = Math.max(from, node.from);
          const visibleTo = Math.min(to, node.to);
          if (visibleFrom < visibleTo) {
            specs.push({
              kind: "syntax",
              from: visibleFrom,
              to: visibleTo,
              syntax: {
                source: state.doc.sliceString(visibleFrom, visibleTo),
                ownerFrom: owner.from,
                ownerTo: owner.to,
              },
            });
          }
          break;
        }
        default:
          if (syntaxNodeNames.has(node.name)) {
            const visibleFrom = Math.max(from, node.from);
            const visibleTo = Math.min(to, node.to);
            const owner = syntaxOwner(node.node);
            if (visibleFrom < visibleTo && owner !== null) {
              const source = state.doc.sliceString(visibleFrom, visibleTo);
              specs.push({
                kind: "syntax",
                from: visibleFrom,
                to: visibleTo,
                syntax: {
                  source,
                  ownerFrom: owner.from,
                  ownerTo: owner.to,
                  previewText: syntaxPreviewText(node.name, source),
                },
              });
            }
          }
      }
    },
  });

  const firstLine = state.doc.lineAt(from).number;
  const lastLine = state.doc.lineAt(Math.max(from, to - 1)).number;
  const scanFrom = state.doc.line(Math.max(1, firstLine - 80)).from;
  const scanTo = state.doc.line(Math.min(state.doc.lines, lastLine + 80)).to;
  const extensionRanges = collectMarkdownExtensionRanges(
    // Syntax coordinates count every line break once, even for CRLF files.
    state.doc.sliceString(scanFrom, scanTo),
    profile,
  ).map((range) => ({
    ...range,
    from: range.from + scanFrom,
    to: range.to + scanFrom,
  }));
  const normalizedMath: {
    range: MarkdownExtensionRange;
    editableFrom: number;
  }[] = [];
  tree.iterate({
    from: scanFrom,
    to: scanTo,
    enter(node) {
      if (
        !["Paragraph", "Task"].includes(node.name) ||
        node.to - node.from > 32768
      )
        return;
      if (!state.doc.sliceString(node.from, node.to).includes("$$")) return;
      const local = readContainerSource(state, tree, node.from, node.to);
      for (const range of collectMarkdownExtensionRanges(
        local.source,
        profile,
      )) {
        if (range.kind !== "block-math") continue;
        const opening = /^ {0,3}\$\$[ \t]*(?:\n)?/u.exec(range.source)!;
        const from = local.position(range.from),
          to = local.position(range.to);
        normalizedMath.push({
          range: {
            ...range,
            from,
            to,
            source: state.doc.sliceString(from, to),
          },
          editableFrom: local.position(range.from + opening[0].length),
        });
      }
    },
  });
  // A list-only fence can also match the raw scan with its first indent.
  // Prefer the parsed projection so its body does not retain outer prefixes.
  for (let index = extensionRanges.length - 1; index >= 0; index--) {
    const old = extensionRanges[index]!;
    if (
      old.kind === "block-math" &&
      normalizedMath.some(
        ({ range }) =>
          range.to === old.to &&
          state.doc.lineAt(range.from).from === state.doc.lineAt(old.from).from,
      )
    )
      extensionRanges.splice(index, 1);
  }
  for (const { range } of normalizedMath)
    if (
      !extensionRanges.some(
        (old) =>
          old.kind === range.kind &&
          old.from === range.from &&
          old.to === range.to,
      )
    )
      extensionRanges.push(range);

  specs.push(
    ...literalSyntax.filter(
      (spec) =>
        !extensionRanges.some(
          (range) => spec.from >= range.from && spec.to <= range.to,
        ),
    ),
    ...mathSensitiveMarks.filter(
      (spec) =>
        !extensionRanges.some(
          (range) =>
            (range.kind === "inline-math" || range.kind === "block-math") &&
            spec.from >= range.from &&
            spec.to <= range.to,
        ),
    ),
  );

  for (const range of extensionRanges) {
    if (range.to < from || range.from > to) continue;
    if (
      range.kind === "footnote-reference" &&
      isFootnoteLiteralContext(state, range.from, tree)
    )
      continue;
    if (/^ {0,3}(?:`{3,}|~{3,})/u.test(range.source)) continue;
    if (range.kind === "inline-math") {
      specs.push({
        kind: "complex-inline",
        from: range.from,
        to: range.to,
        complex: {
          kind: "katex",
          source: range.content ?? "",
          markdown: range.source,
        },
      });
    } else if (range.kind === "block-math") {
      specs.push({
        kind: "complex-block",
        from: range.from,
        to: range.to,
        editableFrom: normalizedMath.find(
          (item) =>
            item.range.from === range.from && item.range.to === range.to,
        )?.editableFrom,
        complex: {
          kind: "katex",
          source: range.content ?? "",
          markdown: range.source,
        },
      });
    } else if (range.kind !== "mermaid") {
      specs.push({
        kind: "extension-preview",
        from: range.from,
        to: range.to,
        extension: range,
      });
    }
  }

  for (const match of state.sliceDoc(from, to).matchAll(/<!---->/gu)) {
    const at = from + match.index;
    if (isInlineStyleBoundary(state, at))
      specs.push({
        kind: "style-boundary",
        from: at,
        to: at + inlineStyleBoundary.length,
      });
  }
  return specs;
}

export function sanitizeImageSource(source: string): string | null {
  const trimmed = source.trim();
  const candidate =
    trimmed.startsWith("<") && trimmed.endsWith(">")
      ? trimmed.slice(1, -1)
      : trimmed;
  if (
    candidate === "" ||
    [...candidate].some((character) => {
      const codePoint = character.codePointAt(0) ?? 0;
      return codePoint <= 0x1f || codePoint === 0x7f;
    })
  ) {
    return null;
  }

  if (/^data:/iu.test(candidate)) {
    return /^data:image\/(?:avif|gif|jpeg|png|webp);base64,[a-z0-9+/]+=*$/iu.test(
      candidate,
    )
      ? candidate
      : null;
  }

  // The desktop resolver checks the opened document's directory before it
  // reads an absolute Windows path. Keep other protocols blocked here.
  if (/^[a-z]:[\\/]/iu.test(candidate)) return candidate;

  const protocol = /^([a-z][a-z0-9+.-]*):/iu
    .exec(candidate)?.[1]
    ?.toLowerCase();
  if (protocol !== undefined && protocol !== "http" && protocol !== "https") {
    return null;
  }

  return candidate;
}

class ImagePreviewWidget extends WidgetType {
  private readonly liveElements = new WeakSet<HTMLElement>();

  constructor(
    private readonly from: number,
    private readonly to: number,
    private readonly source: string | null,
    private readonly alt: string,
    private readonly markdown: string,
    private readonly replacesSource: boolean,
    private readonly resolveImageSource: ImageSourceResolver | undefined,
    private readonly presentation: ImagePresentation | undefined,
  ) {
    super();
  }

  override eq(other: ImagePreviewWidget): boolean {
    return (
      other.from === this.from &&
      other.to === this.to &&
      other.source === this.source &&
      other.alt === this.alt &&
      other.markdown === this.markdown &&
      other.replacesSource === this.replacesSource &&
      other.resolveImageSource === this.resolveImageSource
    );
  }

  override toDOM(view: EditorView): HTMLElement {
    const wrapper = document.createElement("span");
    wrapper.className = "cm-md-image-widget";
    wrapper.dataset.mdImageWidget = "true";
    wrapper.dataset.mdImageFrom = String(this.from);
    if (this.presentation) {
      wrapper.style.maxWidth = "100%";
      wrapper.style.margin = "10px 0";
      const aligned = this.presentation.alignment !== "default";
      wrapper.style.display = aligned ? "block" : "inline-block";
      if (aligned) wrapper.style.textAlign = this.presentation.alignment;
      else if (this.presentation.width)
        wrapper.style.width = this.presentation.width.endsWith("%")
          ? this.presentation.width
          : `${this.presentation.width}px`;
    }
    if (this.replacesSource) wrapper.dataset.mdSourceInline = this.markdown;
    installSourceActivation(
      wrapper,
      view,
      this.from,
      this.to,
      "编辑图片源码",
      Math.min(this.from + 2, this.to),
      false,
    );

    const fallback = document.createElement("span");
    fallback.className = "cm-md-image-fallback";
    fallback.textContent =
      this.source === null
        ? `图片预览已阻止${this.alt ? `：${this.alt}` : ""}`
        : `图片无法加载${this.alt ? `：${this.alt}` : ""}`;

    if (this.source === null) {
      wrapper.append(fallback);
      return wrapper;
    }

    const showImage = (source: string) => {
      if (!this.liveElements.has(wrapper)) return;
      const image = document.createElement("img");
      image.src = source;
      image.alt = this.alt;
      image.loading = "lazy";
      image.decoding = "async";
      image.draggable = false;
      if (this.presentation) {
        image.style.height = "auto";
        image.style.maxHeight = "none";
        image.style.display = "inline-block";
        if (this.presentation.width) {
          image.style.width =
            this.presentation.alignment === "default"
              ? "100%"
              : this.presentation.width.endsWith("%")
                ? this.presentation.width
                : `${this.presentation.width}px`;
        }
      }
      fallback.hidden = true;
      image.addEventListener("error", () => {
        image.hidden = true;
        fallback.hidden = false;
      });
      wrapper.prepend(image);
    };
    this.liveElements.add(wrapper);
    wrapper.append(fallback);
    const external = /^(?:data:|https?:)/iu.test(this.source);
    if (
      external ||
      (this.resolveImageSource === undefined &&
        !/^[a-z]:[\\/]/iu.test(this.source))
    ) {
      showImage(this.source);
    } else if (this.resolveImageSource === undefined) {
      fallback.textContent = `图片预览已阻止${this.alt ? `：${this.alt}` : ""}`;
    } else {
      fallback.textContent = `正在加载图片${this.alt ? `：${this.alt}` : ""}`;
      void this.resolveImageSource(this.source)
        .then((resolved) => {
          if (!this.liveElements.has(wrapper)) return;
          if (resolved === null) {
            fallback.textContent = `图片预览已阻止${this.alt ? `：${this.alt}` : ""}`;
            return;
          }
          showImage(resolved);
        })
        .catch(() => {
          if (!this.liveElements.has(wrapper)) return;
          fallback.textContent = `图片无法加载${this.alt ? `：${this.alt}` : ""}`;
        });
    }
    return wrapper;
  }

  override destroy(dom: HTMLElement): void {
    this.liveElements.delete(dom);
  }

  override ignoreEvent(event: Event): boolean {
    return event.type !== "contextmenu";
  }
}

// CodeMirror may reuse a DOM node with a new equivalent widget instance.
const codeCopyDisposers = new WeakMap<HTMLElement, () => void>();
function disposeCodeCopy(dom: HTMLElement): void {
  codeCopyDisposers.get(dom)?.();
  codeCopyDisposers.delete(dom);
}

class HorizontalRuleWidget extends WidgetType {
  constructor(
    private readonly from: number,
    private readonly to: number,
    private readonly source: string,
  ) {
    super();
  }

  override eq(other: HorizontalRuleWidget): boolean {
    return (
      other.from === this.from &&
      other.to === this.to &&
      other.source === this.source
    );
  }

  override toDOM(view: EditorView): HTMLElement {
    const wrapper = document.createElement("span");
    wrapper.className = "cm-md-horizontal-rule-preview";
    wrapper.dataset.mdHorizontalRulePreview = "true";
    wrapper.dataset.mdSourceInline = this.source;
    installSourceActivation(
      wrapper,
      view,
      this.from,
      this.to,
      "编辑水平线源码",
    );
    return wrapper;
  }

  override ignoreEvent(): boolean {
    return true;
  }
}

class ExtensionPreviewWidget extends WidgetType {
  constructor(
    private readonly from: number,
    private readonly to: number,
    private readonly extension: MarkdownExtensionRange,
    private readonly profile: MarkdownProfile,
    private readonly documentSource: string,
  ) {
    super();
  }

  override eq(other: ExtensionPreviewWidget): boolean {
    return (
      other.from === this.from &&
      other.to === this.to &&
      other.extension.source === this.extension.source &&
      other.extension.kind === this.extension.kind &&
      other.profile === this.profile &&
      other.documentSource === this.documentSource
    );
  }

  override get estimatedHeight(): number {
    return this.extension.kind === "footnote-reference" ? -1 : 72;
  }

  override toDOM(view: EditorView): HTMLElement {
    const wrapper = document.createElement("span");
    wrapper.className = `cm-md-extension-preview cm-md-extension-${this.extension.kind}`;
    wrapper.dataset.mdExtensionPreview = this.extension.kind;
    if (this.extension.kind === "footnote-reference") {
      wrapper.dataset.mdSourceInline = this.extension.source;
    } else {
      wrapper.dataset.mdSourceBlock = this.extension.source;
    }
    const labels: Readonly<Record<MarkdownExtensionRange["kind"], string>> = {
      "front-matter": "文档信息",
      toc: "目录",
      alert: "提示块",
      "footnote-definition": "脚注定义",
      "footnote-reference": "脚注引用",
      "inline-math": "行内公式",
      "block-math": "块级公式",
      mermaid: "Mermaid 图表",
    };
    const definition = this.extension.kind === "footnote-definition";
    const content = definition ? document.createElement("span") : wrapper;
    if (definition) {
      content.className = "cm-md-footnote-content";
      wrapper.setAttribute("role", "group");
      wrapper.setAttribute(
        "aria-label",
        `脚注 ${this.extension.identifier ?? ""}`,
      );
      wrapper.append(content);
    }
    installSourceActivation(
      content,
      view,
      this.from,
      this.to,
      `编辑${labels[this.extension.kind]}源码`,
      this.extension.kind === "footnote-definition"
        ? this.from + Math.max(0, this.extension.source.indexOf(":") + 1)
        : Math.min(this.from + 1, this.to),
      this.extension.kind !== "toc",
      this.extension.kind.startsWith("footnote-")
        ? () =>
            navigateMarkdownFootnote(view, this.from, false, focusPreviewCell)
        : undefined,
    );

    if (this.extension.kind === "footnote-reference") {
      const superscript = document.createElement("sup");
      superscript.textContent = this.extension.identifier ?? "脚注";
      wrapper.append(superscript);
      const description =
        "点击或 Enter 编辑引用；Ctrl/⌘+点击或 Enter 定位脚注。";
      wrapper.setAttribute("aria-description", description);
      wrapper.title = description;
      const showContent = () => {
        const note = readMarkdownFootnotes(view.state)?.definitions.find(
          (item) =>
            footnoteIdentifierKey(item.identifier) ===
            footnoteIdentifierKey(this.extension.identifier ?? ""),
        );
        wrapper.title = note
          ? `${note.content.slice(0, 1000)}\n\n${description}`
          : `尚未定义此脚注。${description}`;
      };
      wrapper.addEventListener("mouseenter", showContent);
      wrapper.addEventListener("focus", showContent);
      return wrapper;
    }

    const renderSource =
      this.extension.kind === "toc"
        ? this.documentSource
        : this.extension.kind === "footnote-definition"
          ? (this.extension.content ?? "")
          : this.extension.source;
    try {
      if (this.extension.kind === "front-matter") {
        const summary = renderDocumentInformationSummary(
          renderSource,
          this.profile,
        );
        if (summary !== null) {
          content.innerHTML = summary;
          return wrapper;
        }
      }
      const html = renderMarkdownToSafeHtml(
        renderSource,
        window,
        this.profile,
        true,
        { documentInformation: "source" },
      );
      if (this.extension.kind === "toc") {
        const container = document.createElement("span");
        container.innerHTML = html;
        const toc = container.querySelector(".md-toc");
        if (toc !== null) wrapper.append(toc.cloneNode(true));
        else wrapper.textContent = "暂无标题";
      } else {
        content.innerHTML = html;
        codeCopyDisposers.set(wrapper, installPreviewCodeCopy(content));
      }
    } catch {
      content.textContent = renderSource;
    }
    if (definition) {
      const label = document.createElement("span");
      label.className = "cm-md-footnote-label";
      label.textContent = `脚注 ${this.extension.identifier ?? ""}`;
      label.setAttribute("aria-hidden", "true");
      content.prepend(label);
      const back = document.createElement("button");
      back.type = "button";
      back.className = "cm-md-footnote-return";
      back.textContent = "返回正文";
      back.setAttribute(
        "aria-label",
        `返回脚注 ${this.extension.identifier ?? ""} 的正文引用`,
      );
      back.title =
        "返回这次查看的引用；未从正文跳转时定位首个引用。Ctrl/⌘+Alt+Enter 也可切换。";
      back.addEventListener("mousedown", (event) => event.preventDefault());
      back.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (
          !navigateMarkdownFootnote(view, this.from, false, focusPreviewCell)
        ) {
          back.textContent = "未找到正文引用";
          back.setAttribute(
            "aria-label",
            `脚注 ${this.extension.identifier ?? ""} 未找到正文引用`,
          );
        }
      });
      wrapper.append(back);
    }
    return wrapper;
  }

  override destroy(dom: HTMLElement): void {
    disposeCodeCopy(dom);
  }

  override ignoreEvent(): boolean {
    return true;
  }
}

function safeHtmlPreview(source: string): string | null {
  if (!isPotentiallyPreviewableHtml(source)) return null;
  const template = document.createElement("template");
  template.innerHTML = source;
  const elements = [...template.content.querySelectorAll("*")];
  if (
    elements.length === 0 ||
    elements.some(
      (element) =>
        !previewableHtmlTags.has(element.localName) ||
        [...element.attributes].some(
          ({ name }) =>
            !["align", "class", "href", "id", "title"].includes(name),
        ),
    )
  ) {
    return null;
  }
  const sanitized = sanitizeRenderedMarkdown(source);
  const clean = document.createElement("template");
  clean.innerHTML = sanitized;
  const originalLinks = elements.filter((element) => element.localName === "a");
  if (
    [...clean.content.querySelectorAll("a")].some(
      (link, index) =>
        originalLinks[index]?.hasAttribute("href") &&
        !link.hasAttribute("href"),
    )
  ) {
    return null;
  }
  clean.content.querySelectorAll("a[href]").forEach((link) => {
    link.removeAttribute("href");
    link.removeAttribute("target");
    link.removeAttribute("rel");
  });
  return clean.innerHTML.trim() === "" ? null : clean.innerHTML;
}

class HtmlPreviewWidget extends WidgetType {
  constructor(
    private readonly from: number,
    private readonly to: number,
    private readonly source: string,
    private readonly block: boolean,
  ) {
    super();
  }

  override eq(other: HtmlPreviewWidget): boolean {
    return (
      other.from === this.from &&
      other.to === this.to &&
      other.source === this.source &&
      other.block === this.block
    );
  }

  override get estimatedHeight(): number {
    return this.block ? 72 : -1;
  }

  override toDOM(view: EditorView): HTMLElement {
    const wrapper = document.createElement("span");
    wrapper.className = `cm-md-html-preview ${this.block ? "cm-md-html-block" : "cm-md-html-inline"}`;
    wrapper.dataset.mdHtmlPreview = this.block ? "block" : "inline";
    if (this.block) wrapper.dataset.mdSourceBlock = this.source;
    else wrapper.dataset.mdSourceInline = this.source;
    installSourceActivation(
      wrapper,
      view,
      this.from,
      this.to,
      "编辑 HTML 源码",
    );
    const safe = safeHtmlPreview(this.source);
    if (safe === null) {
      wrapper.classList.add("cm-md-html-rejected");
      wrapper.textContent = this.source;
    } else {
      wrapper.innerHTML = safe;
      const previewText = wrapper.textContent
        ?.trim()
        .replace(/\s+/gu, " ")
        .slice(0, 80);
      if (previewText) {
        wrapper.setAttribute("aria-label", `编辑 HTML 源码：${previewText}`);
      }
      for (const child of wrapper.children) {
        (child as HTMLElement).inert = true;
      }
    }
    return wrapper;
  }

  override ignoreEvent(): boolean {
    return true;
  }
}

class CodeCopyWidget extends WidgetType {
  constructor(
    private readonly from: number,
    private readonly to: number,
    private readonly block: boolean,
    private readonly languageAvailable = false,
    private readonly readOnly = false,
  ) {
    super();
  }
  override eq(other: CodeCopyWidget): boolean {
    return (
      this.from === other.from &&
      this.to === other.to &&
      this.block === other.block &&
      this.languageAvailable === other.languageAvailable &&
      this.readOnly === other.readOnly
    );
  }
  override toDOM(view: EditorView): HTMLElement {
    const wrapper = view.dom.ownerDocument.createElement("span");
    wrapper.dataset.mdSourceInline = "";
    wrapper.contentEditable = "false";
    if (this.languageAvailable) {
      const language = view.dom.ownerDocument.createElement("button");
      language.type = "button";
      language.className = "cm-md-code-language";
      language.textContent = "语言…";
      language.setAttribute("aria-label", "设置代码块语言");
      language.title = "设置代码块语言或附加信息";
      language.disabled = view.state.readOnly;
      language.addEventListener("mousedown", (event) => event.preventDefault());
      language.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        const range = { from: this.from, to: this.to };
        if (
          view.state.readOnly ||
          view.composing ||
          !isCodeFenceRange(view.state, range)
        )
          return;
        view.state.facet(requestCodeFenceInfo)?.(range);
      });
      wrapper.append(language);
    }
    const { button, dispose } = createCodeCopyButton(
      view.dom.ownerDocument,
      () => codeTextAtRange(view.state, this.from, this.to),
      this.block,
    );
    wrapper.append(button);
    codeCopyDisposers.set(wrapper, dispose);
    return wrapper;
  }
  override destroy(dom: HTMLElement): void {
    disposeCodeCopy(dom);
  }
  override ignoreEvent(): boolean {
    return true;
  }
}

class HiddenPreviewLineWidget extends WidgetType {
  override toDOM(): HTMLElement {
    const placeholder = document.createElement("span");
    placeholder.className = "cm-md-hidden-preview-line";
    placeholder.dataset.mdSourceContinuation = "true";
    placeholder.setAttribute("aria-hidden", "true");
    return placeholder;
  }
}

class HiddenSyntaxWidget extends WidgetType {
  constructor(
    private readonly source: string,
    private readonly previewText: string | undefined,
  ) {
    super();
  }

  override eq(other: HiddenSyntaxWidget): boolean {
    return (
      other.source === this.source && other.previewText === this.previewText
    );
  }

  override toDOM(): HTMLElement {
    const placeholder = document.createElement("span");
    placeholder.className = "cm-md-hidden-syntax";
    placeholder.dataset.mdSourceMark = this.source;
    placeholder.setAttribute("aria-hidden", "true");
    if (this.previewText !== undefined) {
      placeholder.classList.add("cm-md-list-marker-preview");
      placeholder.textContent = this.previewText;
    }
    return placeholder;
  }

  override ignoreEvent(): boolean {
    return false;
  }
}

/** Whether a syntax delimiter belongs to the current cursor or selection. */
export function isProgressiveSyntaxActive(
  state: EditorState,
  spec: ProgressiveDecorationSpec,
): boolean {
  if (spec.syntax === undefined) return true;
  const { ownerFrom, ownerTo } = spec.syntax;
  return selectionForRendering(state).ranges.some((range) =>
    range.empty
      ? range.head >= ownerFrom && range.head <= ownerTo
      : range.from < ownerTo && range.to > ownerFrom,
  );
}

function isPreviewRangeActive(
  state: EditorState,
  from: number,
  to: number,
): boolean {
  const first = state.doc.lineAt(from);
  const start =
    from > first.from && lineContentStart(state, first) === from
      ? first.from
      : from;
  return selectionForRendering(state).ranges.some((range) =>
    range.empty
      ? range.head >= start && range.head <= to
      : range.from < to && range.to > start,
  );
}

class TaskCheckboxWidget extends WidgetType {
  constructor(
    private readonly from: number,
    private readonly checked: boolean,
    private readonly readOnly: boolean,
  ) {
    super();
  }

  override eq(other: TaskCheckboxWidget): boolean {
    return (
      other.from === this.from &&
      other.checked === this.checked &&
      other.readOnly === this.readOnly
    );
  }

  override toDOM(view: EditorView): HTMLElement {
    const input = document.createElement("input");
    input.type = "checkbox";
    input.className = "cm-md-task-checkbox";
    input.dataset.mdTaskCheckbox = "true";
    input.checked = this.checked;
    input.disabled = this.readOnly;
    input.setAttribute(
      "aria-label",
      this.checked ? "将任务标记为未完成" : "将任务标记为已完成",
    );
    input.addEventListener("change", () => {
      if (view.state.readOnly) return;
      const marker = view.state.sliceDoc(this.from, this.from + 3);
      if (!/^\[[ xX]\]$/u.test(marker)) return;
      view.dispatch({
        changes: {
          from: this.from + 1,
          to: this.from + 2,
          insert: input.checked ? "x" : " ",
        },
        userEvent: "input.task-toggle",
      });
      view.focus();
    });
    return input;
  }

  override ignoreEvent(): boolean {
    return true;
  }
}

class ContainerPrefixWidget extends WidgetType {
  private readonly key: string;
  constructor(
    private readonly line: ContainerLine,
    private readonly source: string,
    private readonly readOnly: boolean,
  ) {
    super();
    this.key = JSON.stringify([line, source, readOnly]);
  }

  override eq(other: ContainerPrefixWidget): boolean {
    return this.key === other.key;
  }

  override toDOM(view: EditorView): HTMLElement {
    const prefix = document.createElement("span");
    prefix.className = "cm-md-container-prefix";
    prefix.dataset.mdSourceMark = this.source;
    for (const marker of this.line.markers) {
      const element = marker.task
        ? new TaskCheckboxWidget(
            marker.from,
            /[xX]/u.test(marker.source),
            this.readOnly,
          ).toDOM(view)
        : document.createElement("span");
      if (!marker.task) {
        element.textContent = marker.label;
        element.className = "cm-md-container-list-marker";
        element.setAttribute("aria-hidden", "true");
      }
      element.style.position = "absolute";
      element.style.left = `calc(${marker.offset - this.line.indent}em - var(--md-container-content-padding, 0em))`;
      element.style.top = "0";
      element.style.width = marker.task ? "1em" : `${marker.width - 0.3}em`;
      element.style.margin = "0";
      element.style.textAlign = marker.task ? "left" : "right";
      prefix.append(element);
    }
    return prefix;
  }

  override ignoreEvent(event: Event): boolean {
    return (
      event.target instanceof Element &&
      event.target.closest("[data-md-task-checkbox]") !== null
    );
  }
}

const complexPreviewSources = new WeakMap<
  Element,
  {
    from: number;
    to: number;
    markdown: string;
    kind: ComplexBlockKind;
    source: string;
    displayMode: boolean;
  }
>();

export function readComplexPreviewSource(state: EditorState, target: Element) {
  const widget = target.closest("[data-md-complex-widget]");
  const preview = widget && complexPreviewSources.get(widget);
  if (
    !preview ||
    preview.to > state.doc.length ||
    state.doc.sliceString(preview.from, preview.to) !==
      preview.markdown.replaceAll("\r\n", "\n")
  )
    return null;
  const { kind, source, displayMode } = preview;
  return { kind, source, displayMode };
}

class ComplexBlockWidget extends WidgetType {
  private readonly controllers = new WeakMap<HTMLElement, AbortController>();

  constructor(
    private readonly from: number,
    private readonly to: number,
    private readonly kind: ComplexBlockKind,
    private readonly source: string,
    private readonly markdown: string,
    private readonly replacesSource: boolean,
    private readonly renderer: ComplexBlockRenderer | undefined,
    private readonly inline = false,
    private readonly editableFrom = from +
      Math.max(0, markdown.indexOf(source)),
  ) {
    super();
  }

  override eq(other: ComplexBlockWidget): boolean {
    return (
      other.from === this.from &&
      other.to === this.to &&
      other.kind === this.kind &&
      other.source === this.source &&
      other.markdown === this.markdown &&
      other.replacesSource === this.replacesSource &&
      other.renderer === this.renderer &&
      other.inline === this.inline &&
      other.editableFrom === this.editableFrom
    );
  }

  override get estimatedHeight(): number {
    if (this.inline) return -1;
    return this.kind === "mermaid" ? 260 : 120;
  }

  override toDOM(view: EditorView): HTMLElement {
    const wrapper = document.createElement("span");
    wrapper.className = "cm-md-complex-widget";
    wrapper.dataset.mdComplexWidget = this.kind;
    wrapper.dataset.mdRenderState = "loading";
    complexPreviewSources.set(wrapper, {
      from: this.from,
      to: this.to,
      markdown: this.markdown,
      kind: this.kind,
      source: this.source,
      displayMode: !this.inline,
    });
    if (this.replacesSource) {
      if (this.inline) wrapper.dataset.mdSourceInline = this.markdown;
      else wrapper.dataset.mdSourceBlock = this.markdown;
    }
    if (this.inline) wrapper.classList.add("cm-md-complex-inline");
    installSourceActivation(
      wrapper,
      view,
      this.from,
      this.to,
      this.kind === "katex" ? "编辑 KaTeX 数学源码" : "编辑 Mermaid 图表源码",
      this.editableFrom,
      false,
    );

    const content = document.createElement("span");
    content.className = "cm-md-complex-content";
    const status = document.createElement("span");
    status.className = "cm-md-complex-status";
    status.setAttribute("role", "status");
    status.textContent = `正在渲染 ${this.kind === "katex" ? "KaTeX" : "Mermaid"}…`;
    wrapper.append(content, status);

    const controller = new AbortController();
    this.controllers.set(wrapper, controller);
    void this.render(wrapper, content, status, controller.signal);
    return wrapper;
  }

  override destroy(dom: HTMLElement): void {
    this.controllers.get(dom)?.abort();
    this.controllers.delete(dom);
    complexPreviewSources.delete(dom);
  }

  override ignoreEvent(): boolean {
    return true;
  }

  private async render(
    wrapper: HTMLElement,
    content: HTMLElement,
    status: HTMLElement,
    signal: AbortSignal,
  ) {
    try {
      if (this.renderer === undefined) throw new Error("渲染器不可用");
      await this.renderer({
        container: content,
        source: this.source,
        signal,
        displayMode: !this.inline,
      });
      if (signal.aborted) return;
      if (!content.hasChildNodes()) throw new Error("渲染器未生成内容");
      wrapper.dataset.mdRenderState = "ready";
      status.remove();
    } catch (error) {
      if (signal.aborted) return;
      content.replaceChildren();
      wrapper.dataset.mdRenderState = "error";
      status.className = "cm-md-complex-status cm-md-complex-error";
      const message = error instanceof Error ? error.message : String(error);
      status.textContent = `${this.kind === "katex" ? "公式" : "图表"}预览失败：${message.slice(0, 240)}。源码仍可编辑和保存。`;
    }
  }
}

/** Preserve the existing table controls and container geometry in a block view. */
class TableBlockWidget extends WidgetType {
  private readonly presentationKey: string;

  constructor(
    private readonly table: TablePreviewWidget,
    private readonly container: ContainerLine | undefined,
    private readonly prefix: string,
    private readonly readOnly: boolean,
  ) {
    super();
    this.presentationKey = JSON.stringify([container, prefix, readOnly]);
  }

  override eq(other: TableBlockWidget): boolean {
    return (
      this.presentationKey === other.presentationKey &&
      this.table.eq(other.table)
    );
  }

  override get estimatedHeight(): number {
    return this.table.estimatedHeight;
  }

  private present(dom: HTMLElement, view: EditorView) {
    dom.className = "cm-line cm-md-table-block";
    const line = this.container;
    if (line) {
      dom.classList.add("cm-md-container-line");
      dom.dataset.mdContainerDepth = String(
        line.quoteOffsets.length + line.listDepth,
      );
      dom.dataset.mdQuoteDepth = String(line.quoteOffsets.length);
      dom.dataset.mdListDepth = String(line.listDepth);
      dom.dataset.mdPrefixActive = "false";
      dom.style.setProperty("--md-container-indent", `${line.indent}em`);
      dom.style.setProperty(
        "--md-container-guides",
        line.quoteOffsets
          .map(
            (offset) =>
              `linear-gradient(to right, transparent ${offset}em, var(--accent-strong, #c49370) ${offset}em, var(--accent-strong, #c49370) calc(${offset}em + 3px), transparent calc(${offset}em + 3px))`,
          )
          .join(", ") || "none",
      );
    } else {
      for (const key of [
        "mdContainerDepth",
        "mdQuoteDepth",
        "mdListDepth",
        "mdPrefixActive",
      ])
        delete dom.dataset[key];
      dom.style.removeProperty("--md-container-indent");
      dom.style.removeProperty("--md-container-guides");
    }
    if (dom.dataset.mdTablePresentation !== this.presentationKey) {
      dom.querySelector(":scope > .cm-md-container-prefix")?.remove();
      if (line?.markers.length)
        dom.prepend(
          new ContainerPrefixWidget(line, this.prefix, this.readOnly).toDOM(
            view,
          ),
        );
      dom.dataset.mdTablePresentation = this.presentationKey;
    }
  }

  override toDOM(view: EditorView): HTMLElement {
    const dom = document.createElement("div");
    dom.append(this.table.toDOM(view));
    this.present(dom, view);
    return dom;
  }

  override updateDOM(dom: HTMLElement, view: EditorView): boolean {
    const table = dom.querySelector<HTMLElement>(
      ":scope > .cm-md-table-preview",
    );
    if (!table || !this.table.updateDOM(table, view)) return false;
    this.present(dom, view);
    return true;
  }

  override ignoreEvent(event: Event): boolean {
    return (
      event.target instanceof Element &&
      event.target.closest(".cm-md-table-preview, [data-md-task-checkbox]") !==
        null
    );
  }

  override destroy(dom: HTMLElement): void {
    const table = dom.querySelector<HTMLElement>(
      ":scope > .cm-md-table-preview",
    );
    if (table) this.table.destroy(table);
  }
}

function buildTableBlocks(state: EditorState): DecorationSet {
  const cell = state.field(previewCellState, false);
  // Cell state has already validated its table. Reuse completed parser work
  // without forcing a whole-document parse for ordinary prose edits.
  const tree =
    (cell && ensureSyntaxTree(state, cell.to, 0)) || syntaxTree(state);
  const ranges: Range<Decoration>[] = [];
  let activeFound = false;
  const add = (from: number, to: number) => {
    if (cell?.from === from) {
      activeFound = true;
      to = cell.to;
    }
    if (isPreviewRangeActive(state, from, to) && cell?.from !== from) return;
    const line = state.doc.lineAt(from);
    const container = collectContainerLines(
      state,
      tree,
      line.from,
      line.to,
    ).find((item) => item.from === line.from);
    const table = new TablePreviewWidget(
      from,
      to,
      state.sliceDoc(from, to),
      cell?.from === from ? cell : null,
    );
    ranges.push(
      Decoration.replace({
        block: true,
        widget: new TableBlockWidget(
          table,
          container,
          container ? state.sliceDoc(container.from, container.prefixTo) : "",
          state.readOnly,
        ),
      }).range(line.from, state.doc.lineAt(Math.max(from, to - 1)).to),
    );
  };
  tree.iterate({
    enter(node) {
      if (node.name === "Table") {
        add(node.from, node.to);
        return false;
      }
      if (
        headingNames.has(node.name) ||
        ["Paragraph", "FencedCode", "CodeBlock", "HTMLBlock"].includes(
          node.name,
        )
      )
        return false;
    },
  });
  // A budget-limited published tree must not destroy an active cell's DOM.
  if (cell && !activeFound) add(cell.from, cell.to);
  return Decoration.set(ranges, true);
}

const tableBlockDecorations = StateField.define<DecorationSet>({
  create: buildTableBlocks,
  update(value, transaction) {
    const before = transaction.startState,
      after = transaction.state;
    return transaction.docChanged ||
      selectionForRendering(before) !== selectionForRendering(after) ||
      transaction.reconfigured ||
      syntaxTree(before) !== syntaxTree(after) ||
      before.field(previewCellState, false) !==
        after.field(previewCellState, false) ||
      transaction.effects.some((effect) =>
        effect.is(refreshProgressiveRendering),
      )
      ? buildTableBlocks(after)
      : value;
  },
  provide: (field) => EditorView.decorations.from(field),
});

function buildDecorations(
  view: EditorView,
  complexRenderers: ComplexBlockRenderers,
  profile: MarkdownProfile,
  resolveImageSource: ImageSourceResolver | undefined,
): DecorationSet {
  const ranges = [];
  const copiedRanges = new Set<string>();
  const tableBlocks: { from: number; to: number }[] = [];
  view.state
    .field(tableBlockDecorations, false)
    ?.between(0, view.state.doc.length, (from, to) => {
      tableBlocks.push({ from, to });
    });
  const tables = new Set<string>();
  const visibleSpecs = view.visibleRanges
    .flatMap(({ from, to }) =>
      collectProgressiveDecorations(view.state, from, to, profile),
    )
    .filter((spec) => {
      if (spec.kind !== "table-preview") return true;
      const key = `${spec.from}:${spec.to}`;
      if (tables.has(key)) return false;
      tables.add(key);
      return true;
    });
  const inactivePreviews = visibleSpecs.filter(
    (spec) =>
      (spec.kind === "image" ||
        spec.kind === "complex-block" ||
        spec.kind === "complex-inline" ||
        spec.kind === "extension-preview" ||
        spec.kind === "html-preview" ||
        spec.kind === "table-preview" ||
        spec.kind === "horizontal-rule") &&
      (!isPreviewRangeActive(view.state, spec.from, spec.to) ||
        (spec.kind === "table-preview" &&
          isTableCellEditing(view.state, spec.from))),
  );
  const containerLines = new Map(
    visibleSpecs.flatMap((spec) =>
      spec.container ? [[spec.from, spec.container] as const] : [],
    ),
  );
  const shownContainers = new Set<number>();
  const prefixActive = (line: ContainerLine) =>
    !view.state.readOnly &&
    selectionForRendering(view.state).ranges.some((range) =>
      range.empty
        ? range.head >= line.from && range.head < line.prefixTo
        : range.from < line.prefixTo && range.to > line.from,
    );
  const wholeLinePreview = (from: number) =>
    inactivePreviews.some(
      (preview) =>
        view.state.doc.lineAt(preview.from).from === from &&
        (preview.kind === "table-preview" ||
          preview.kind === "complex-block" ||
          (preview.kind === "html-preview" && preview.html?.block) ||
          (preview.kind === "extension-preview" &&
            preview.extension?.kind !== "footnote-reference") ||
          (preview.kind === "image" &&
            view.state.doc.lineAt(preview.to).number !==
              view.state.doc.lineAt(preview.from).number)),
    );
  const replaceLinesWithPreview = (
    from: number,
    to: number,
    widget: WidgetType,
    hideLeadingBom = false,
  ) => {
    let line = view.state.doc.lineAt(from);
    const finalLine = view.state.doc.lineAt(Math.max(from, to - 1)).number;
    let first = true;
    while (line.number <= finalLine) {
      const lineWidget = first ? widget : new HiddenPreviewLineWidget();
      // CodeMirror's special-character widget owns the BOM separately. Start
      // this preview after it so that it cannot replace the whole first widget.
      const afterBom =
        first &&
        hideLeadingBom &&
        line.from === 0 &&
        line.text.startsWith("\uFEFF");
      const textFrom = afterBom ? 1 : line.from;
      if (afterBom)
        ranges.push(
          Decoration.line({ class: "cm-md-preview-leading-bom" }).range(0),
        );
      if (!first) {
        // Replacing text alone leaves the source line's line box in the
        // document. Collapse only continuation lines owned by this preview;
        // real blank lines outside the block must keep their normal height.
        ranges.push(
          Decoration.line({ class: "cm-md-preview-continuation" }).range(
            line.from,
          ),
        );
      }
      ranges.push(
        textFrom < line.to
          ? Decoration.replace({ widget: lineWidget }).range(textFrom, line.to)
          : Decoration.widget({ widget: lineWidget }).range(textFrom),
      );
      first = false;
      if (line.number === view.state.doc.lines) break;
      line = view.state.doc.line(line.number + 1);
    }
  };

  for (const spec of visibleSpecs) {
    if (
      tableBlocks.some(
        (block) => spec.from >= block.from && spec.to <= block.to,
      )
    )
      continue;
    if (
      inactivePreviews.some(
        (preview) =>
          preview !== spec &&
          spec.from >= preview.from &&
          spec.to <= preview.to,
      )
    ) {
      continue;
    }

    if (spec.kind === "container-line" && spec.container) {
      if (shownContainers.has(spec.from)) continue;
      shownContainers.add(spec.from);
      const line = spec.container;
      const active = prefixActive(line);
      const indent = active ? 0 : line.indent;
      const guides = active
        ? "none"
        : line.quoteOffsets
            .map(
              (offset) =>
                `linear-gradient(to right, transparent ${offset}em, var(--accent-strong, #c49370) ${offset}em, var(--accent-strong, #c49370) calc(${offset}em + 3px), transparent calc(${offset}em + 3px))`,
            )
            .join(", ") || "none";
      ranges.push(
        Decoration.line({
          class: "cm-md-container-line",
          attributes: {
            "data-md-container-depth": String(
              line.quoteOffsets.length + line.listDepth,
            ),
            "data-md-quote-depth": String(line.quoteOffsets.length),
            "data-md-list-depth": String(line.listDepth),
            "data-md-prefix-active": String(active),
            style: `--md-container-indent: ${indent}em; --md-container-guides: ${guides};`,
          },
        }).range(spec.from),
      );
      if (!active && line.prefixTo > line.from) {
        const widget = new ContainerPrefixWidget(
          line,
          view.state.doc.sliceString(line.from, line.prefixTo),
          view.state.readOnly,
        );
        if (wholeLinePreview(line.from)) {
          if (line.markers.length)
            ranges.push(
              Decoration.widget({ widget, side: -1 }).range(line.from),
            );
        } else {
          ranges.push(
            Decoration.replace({ widget }).range(line.from, line.prefixTo),
          );
        }
      }
      continue;
    }

    const line = containerLines.get(view.state.doc.lineAt(spec.from).from);
    if (
      (spec.kind === "syntax" || spec.kind === "task") &&
      line &&
      spec.from >= line.from &&
      spec.to <= line.prefixTo
    ) {
      if (prefixActive(line))
        ranges.push(
          Decoration.mark({ class: "cm-md-syntax cm-md-syntax-active" }).range(
            spec.from,
            spec.to,
          ),
        );
      continue;
    }

    if (spec.kind === "code-copy" && spec.codeCopy !== undefined) {
      const key = `${spec.codeCopy.from}:${spec.codeCopy.to}`;
      if (copiedRanges.has(key)) continue;
      copiedRanges.add(key);
      ranges.push(
        Decoration.widget({
          widget: new CodeCopyWidget(
            spec.codeCopy.from,
            spec.codeCopy.to,
            spec.codeCopy.block,
            spec.codeCopy.block &&
              view.state.facet(requestCodeFenceInfo) !== null &&
              isCodeFenceRange(view.state, spec.codeCopy),
            view.state.readOnly,
          ),
          side: 1,
        }).range(spec.from),
      );
      continue;
    }

    if (
      spec.kind === "quote-line" ||
      spec.kind === "list-line" ||
      spec.kind === "paragraph-gap" ||
      spec.kind === "table-line"
    ) {
      ranges.push(
        Decoration.line({ class: `cm-md-${spec.kind}` }).range(spec.from),
      );
      continue;
    }

    if (spec.kind === "code-block-line") {
      const classes = ["cm-md-code-block-line"];
      const code = spec.codeBlock;
      if (code?.first) classes.push("cm-md-code-block-start");
      if (code?.last) classes.push("cm-md-code-block-end");
      ranges.push(
        Decoration.line({
          class: classes.join(" "),
          ...(code?.number !== undefined
            ? {
                attributes: {
                  "data-md-code-line": String(code.number),
                  style: `--md-code-number-width:${code.digits}ch`,
                },
              }
            : {}),
        }).range(spec.from),
      );
      continue;
    }

    if (spec.kind === "task") {
      ranges.push(
        Decoration.replace({
          widget: new TaskCheckboxWidget(
            spec.from,
            spec.checked ?? false,
            view.state.readOnly,
          ),
        }).range(spec.from, spec.to),
      );
      continue;
    }

    if (spec.kind === "style-boundary") {
      ranges.push(
        Decoration.replace({
          widget: new HiddenSyntaxWidget(inlineStyleBoundary, undefined),
        }).range(spec.from, spec.to),
      );
      continue;
    }

    if (spec.kind === "syntax" && spec.syntax !== undefined) {
      if (isProgressiveSyntaxActive(view.state, spec)) {
        ranges.push(
          Decoration.mark({ class: "cm-md-syntax cm-md-syntax-active" }).range(
            spec.from,
            spec.to,
          ),
        );
      } else {
        ranges.push(
          Decoration.replace({
            widget: new HiddenSyntaxWidget(
              spec.syntax.source,
              spec.syntax.previewText,
            ),
          }).range(spec.from, spec.to),
        );
      }
      continue;
    }

    if (spec.kind === "image" && spec.image !== undefined) {
      const active = isPreviewRangeActive(view.state, spec.from, spec.to);
      const widget = new ImagePreviewWidget(
        spec.from,
        spec.to,
        spec.image.source,
        spec.image.alt,
        spec.image.markdown,
        !active,
        resolveImageSource,
        spec.image.presentation,
      );
      if (
        !active &&
        view.state.doc.lineAt(spec.from).number !==
          view.state.doc.lineAt(spec.to).number
      ) {
        replaceLinesWithPreview(spec.from, spec.to, widget);
        continue;
      }
      ranges.push(
        active
          ? Decoration.widget({ widget, side: 1 }).range(spec.to)
          : Decoration.replace({ widget }).range(spec.from, spec.to),
      );
      continue;
    }

    if (spec.kind === "table-preview") continue;

    if (spec.kind === "horizontal-rule" && spec.horizontalRule !== undefined) {
      if (!isPreviewRangeActive(view.state, spec.from, spec.to)) {
        ranges.push(
          Decoration.replace({
            widget: new HorizontalRuleWidget(
              spec.from,
              spec.to,
              spec.horizontalRule.source,
            ),
          }).range(spec.from, spec.to),
        );
      } else {
        ranges.push(
          Decoration.mark({ class: "cm-md-syntax cm-md-syntax-active" }).range(
            spec.from,
            spec.to,
          ),
        );
      }
      continue;
    }

    if (spec.kind === "extension-preview" && spec.extension !== undefined) {
      const active = isPreviewRangeActive(view.state, spec.from, spec.to);
      if (active) {
        ranges.push(
          Decoration.mark({ class: "cm-md-syntax cm-md-syntax-active" }).range(
            spec.from,
            spec.to,
          ),
        );
        continue;
      }
      const widget = new ExtensionPreviewWidget(
        spec.from,
        spec.to,
        spec.extension,
        profile,
        spec.extension.kind === "toc" ? view.state.sliceDoc() : "",
      );
      if (spec.extension.kind === "footnote-reference") {
        ranges.push(Decoration.replace({ widget }).range(spec.from, spec.to));
      } else {
        replaceLinesWithPreview(
          spec.from,
          spec.to,
          widget,
          spec.extension.kind === "front-matter",
        );
      }
      continue;
    }

    if (spec.kind === "html-preview" && spec.html !== undefined) {
      if (!isPreviewRangeActive(view.state, spec.from, spec.to)) {
        const widget = new HtmlPreviewWidget(
          spec.from,
          spec.to,
          spec.html.source,
          spec.html.block,
        );
        if (spec.html.block)
          replaceLinesWithPreview(spec.from, spec.to, widget);
        else
          ranges.push(Decoration.replace({ widget }).range(spec.from, spec.to));
      } else {
        ranges.push(
          Decoration.mark({ class: "cm-md-syntax cm-md-syntax-active" }).range(
            spec.from,
            spec.to,
          ),
        );
      }
      continue;
    }

    if (spec.kind === "complex-inline" && spec.complex !== undefined) {
      const active = isPreviewRangeActive(view.state, spec.from, spec.to);
      const widget = new ComplexBlockWidget(
        spec.from,
        spec.to,
        spec.complex.kind,
        spec.complex.source,
        spec.complex.markdown,
        !active,
        complexRenderers[spec.complex.kind],
        true,
        spec.editableFrom,
      );
      ranges.push(
        active
          ? Decoration.widget({ widget, side: 1 }).range(spec.to)
          : Decoration.replace({ widget }).range(spec.from, spec.to),
      );
      continue;
    }

    if (spec.kind === "complex-block" && spec.complex !== undefined) {
      const active = isPreviewRangeActive(view.state, spec.from, spec.to);
      const widget = new ComplexBlockWidget(
        spec.from,
        spec.to,
        spec.complex.kind,
        spec.complex.source,
        spec.complex.markdown,
        !active,
        complexRenderers[spec.complex.kind],
        false,
        spec.editableFrom,
      );
      if (active) {
        ranges.push(Decoration.widget({ widget, side: 1 }).range(spec.to));
      } else {
        replaceLinesWithPreview(spec.from, spec.to, widget);
      }
      continue;
    }

    if (spec.from < spec.to) {
      ranges.push(
        Decoration.mark({
          class: `cm-md-${spec.kind}`,
          tagName:
            spec.kind === "superscript"
              ? "sup"
              : spec.kind === "subscript"
                ? "sub"
                : undefined,
        }).range(spec.from, spec.to),
      );
    }
  }

  return Decoration.set(ranges, true);
}

const refreshProgressiveRendering = StateEffect.define<void>();

class ProgressiveRenderer {
  decorations: DecorationSet;
  private composing = false;

  constructor(
    view: EditorView,
    private readonly complexRenderers: ComplexBlockRenderers,
    private readonly profile: MarkdownProfile,
    private readonly resolveImageSource: ImageSourceResolver | undefined,
  ) {
    this.decorations = buildDecorations(
      view,
      complexRenderers,
      profile,
      resolveImageSource,
    );
  }

  update(update: ViewUpdate) {
    if (this.composing || update.view.composing) {
      if (update.docChanged) {
        this.decorations = this.decorations.map(update.changes);
      }
      return;
    }

    if (
      update.docChanged ||
      update.viewportChanged ||
      selectionForRendering(update.startState) !==
        selectionForRendering(update.state) ||
      update.geometryChanged ||
      update.state.field(previewCellState, false) !==
        update.startState.field(previewCellState, false) ||
      update.transactions.some((transaction) =>
        transaction.effects.some((effect) =>
          effect.is(refreshProgressiveRendering),
        ),
      )
    ) {
      this.decorations = this.composing
        ? Decoration.none
        : buildDecorations(
            update.view,
            this.complexRenderers,
            this.profile,
            this.resolveImageSource,
          );
    }
  }

  startComposition() {
    this.composing = true;
    // Keep the existing decoration set mapped through composition changes.
    // Rebuilding widgets here can interrupt the platform IME's DOM range.
  }

  finishComposition(view: EditorView) {
    this.composing = false;
    view.dispatch({ effects: refreshProgressiveRendering.of() });
  }
}

function createProgressiveRenderingPlugin(
  complexRenderers: ComplexBlockRenderers,
  profile: MarkdownProfile,
  resolveImageSource: ImageSourceResolver | undefined,
) {
  return ViewPlugin.fromClass(
    class extends ProgressiveRenderer {
      constructor(view: EditorView) {
        super(view, complexRenderers, profile, resolveImageSource);
      }
    },
    {
      decorations: (renderer) => renderer.decorations,
      eventHandlers: {
        compositionstart() {
          this.startComposition();
        },
        compositionend(_event, view) {
          this.finishComposition(view);
        },
      },
    },
  );
}

const progressiveRenderingTheme = EditorView.theme({
  "&.cm-md-hybrid .cm-md-heading-1": {
    fontSize: "1.8em",
    fontWeight: "750",
    letterSpacing: "-0.025em",
  },
  "&.cm-md-hybrid .cm-md-heading-2": {
    fontSize: "1.5em",
    fontWeight: "720",
    letterSpacing: "-0.018em",
  },
  "&.cm-md-hybrid .cm-md-heading-3": {
    fontSize: "1.28em",
    fontWeight: "700",
  },
  "&.cm-md-hybrid .cm-md-heading-4, &.cm-md-hybrid .cm-md-heading-5, &.cm-md-hybrid .cm-md-heading-6":
    {
      fontWeight: "700",
    },
  "&.cm-md-hybrid .cm-md-emphasis": { fontStyle: "italic" },
  "&.cm-md-hybrid .cm-md-paragraph-gap": {
    lineHeight: "var(--md-paragraph-gap, inherit)",
  },
  "&.cm-md-hybrid .cm-md-strong": { fontWeight: "750" },
  "&.cm-md-hybrid .cm-md-underline": { textDecoration: "underline" },
  "&.cm-md-hybrid .cm-md-highlight": {
    backgroundColor: "var(--highlight-surface, #ffe08a)",
    borderRadius: "2px",
  },
  "&.cm-md-hybrid .cm-md-strikethrough": {
    color: "var(--text-soft, #82786d)",
    textDecoration: "line-through",
  },
  "&.cm-md-hybrid .cm-md-link": {
    color: "var(--accent, #8a4e31)",
    textDecoration: "underline",
    textDecorationColor: "var(--accent-strong, #c89575)",
    textUnderlineOffset: "0.18em",
  },
  "&.cm-md-hybrid .cm-md-syntax": {
    color: "var(--text-faint, #a49b8f)",
  },
  // Invisible boxes can still win CodeMirror's coordinate hit test when a
  // styled line has multiple text sizes or several adjacent replacements.
  "&.cm-md-hybrid .cm-md-hidden-syntax:not(.cm-md-list-marker-preview)": {
    display: "none",
  },
  "&.cm-md-hybrid .cm-md-list-marker-preview": {
    display: "inline-block",
    width: "auto",
    minWidth: "1.15em",
    overflow: "visible",
    color: "var(--text-muted, #625c53)",
    textAlign: "center",
  },
  "&.cm-md-hybrid .cm-line.cm-md-quote-line": {
    borderLeft: "3px solid var(--accent-strong, #c49370)",
    paddingLeft: "14px",
    color: "var(--text-muted, #625c53)",
    backgroundColor: "var(--active-line, #8d654808)",
  },
  "&.cm-md-hybrid .cm-line.cm-md-list-line": { paddingLeft: "4px" },
  "&.cm-md-hybrid .cm-line.cm-md-table-line": {
    borderLeft: "1px solid var(--border, #d8ccbc)",
    borderRight: "1px solid var(--border, #d8ccbc)",
    padding: "1px 10px",
    backgroundColor: "var(--surface-translucent, #fffaf080)",
  },
  ".cm-md-task-checkbox": {
    width: "1em",
    height: "1em",
    margin: "0 0.45em 0 0",
    accentColor: "var(--accent-strong, #9b5c39)",
    verticalAlign: "-0.1em",
    cursor: "pointer",
  },
  "&.cm-md-hybrid .cm-md-code": {
    fontFamily: '"Cascadia Code", "SFMono-Regular", Consolas, monospace',
    padding: ".12em .3em",
    borderRadius: "4px",
    color: "var(--editor-fg, #292722)",
    backgroundColor: "var(--inline-code-bg, #eee5d9)",
    boxDecorationBreak: "clone",
  },
  "&.cm-md-hybrid .cm-line.cm-md-code-block-line": {
    fontFamily: '"Cascadia Code", "SFMono-Regular", Consolas, monospace',
    lineHeight: "1.72",
    padding: "0 1em",
    borderLeft: "1px solid var(--code-border, #d9d2c5)",
    borderRight: "1px solid var(--code-border, #d9d2c5)",
    color: "var(--editor-fg, #292722)",
    backgroundColor: "var(--code-block-bg, #f7efe4)",
  },
  "&.cm-md-hybrid .cm-line.cm-md-code-block-start": {
    position: "relative",
    paddingRight: "5.5em",
    paddingTop: ".75em",
    borderTop: "1px solid var(--code-border, #d9d2c5)",
    borderTopLeftRadius: "6px",
    borderTopRightRadius: "6px",
  },
  "&.cm-md-hybrid .cm-line.cm-md-code-block-end": {
    paddingBottom: ".75em",
    borderBottom: "1px solid var(--code-border, #d9d2c5)",
    borderBottomLeftRadius: "6px",
    borderBottomRightRadius: "6px",
  },
  "&.cm-md-hybrid .cm-line.cm-md-container-line": {
    position: "relative",
    marginInlineStart: "var(--md-container-indent, 0em)",
    paddingLeft: "0",
    borderLeft: "none",
  },
  "&.cm-md-hybrid .cm-line.cm-md-container-line::before": {
    content: '""',
    position: "absolute",
    left: "calc(-1 * var(--md-container-indent, 0em) - var(--md-container-border-offset, 0px))",
    top: "0",
    bottom: "0",
    width: "var(--md-container-indent, 0em)",
    backgroundImage: "var(--md-container-guides, none)",
    pointerEvents: "none",
  },
  "&.cm-md-hybrid .cm-line.cm-md-container-line.cm-md-code-block-line": {
    paddingLeft: "1em",
    borderLeft: "1px solid var(--code-border, #d9d2c5)",
    "--md-container-border-offset": "1px",
    "--md-container-content-padding": "1em",
  },
  "&.cm-md-hybrid .cm-line.cm-md-container-line.cm-md-code-block-start::before":
    {
      top: "-1px",
    },
  "&.cm-md-hybrid .cm-line.cm-md-container-line.cm-md-code-block-end::before": {
    bottom: "-1px",
  },
  "&.cm-md-hybrid.cm-md-code-line-numbers .cm-line[data-md-code-line]": {
    position: "relative",
    "--md-container-content-padding": "calc(2em + var(--md-code-number-width))",
    paddingLeft: "var(--md-container-content-padding)",
  },
  "&.cm-md-hybrid.cm-md-code-line-numbers .cm-line[data-md-code-line]::after": {
    content: 'attr(data-md-code-line) / ""',
    position: "absolute",
    insetInlineStart: ".65em",
    top: "0",
    width: "var(--md-code-number-width)",
    textAlign: "end",
    color: "var(--text-muted, #625c53)",
    pointerEvents: "none",
    userSelect: "none",
  },
  "&.cm-md-hybrid.cm-md-code-line-numbers .cm-line.cm-md-code-block-start[data-md-code-line]::after":
    {
      top: ".75em",
    },
  ".cm-md-container-prefix": {
    display: "inline-block",
    position: "relative",
    width: "0",
    height: "1em",
    overflow: "visible",
    verticalAlign: "baseline",
  },
  ".cm-md-container-list-marker": {
    display: "block",
    color: "var(--text-muted, #625c53)",
  },
  "&.cm-md-hybrid .cm-md-code-info": {
    color: "var(--text-muted, #7c6759)",
    fontSize: "0.82em",
    fontWeight: "650",
  },
  ".md-code-copy": {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    verticalAlign: "middle",
    marginLeft: ".25em",
    minWidth: "1.7em",
    minHeight: "1.7em",
    padding: ".1em .3em",
    border: "1px solid var(--code-border, #d9d2c5)",
    borderRadius: "4px",
    background: "var(--code-block-bg, #f7efe4)",
    color: "var(--editor-fg, #292722)",
    font: "12px/1.4 system-ui, sans-serif",
    cursor: "pointer",
    opacity: ".7",
  },
  ".md-code-copy:hover, .md-code-copy:focus-visible": { opacity: "1" },
  ".md-code-copy:focus-visible": {
    outline: "2px solid var(--accent-strong, #9b5c39)",
    outlineOffset: "2px",
  },
  ".md-code-copy-block": {
    position: "absolute",
    right: ".65em",
    top: ".65em",
    minWidth: "5em",
    margin: "0",
  },
  ".cm-md-code-language": {
    display: "inline-flex",
    alignItems: "center",
    font: "12px/1.4 system-ui,sans-serif",
    padding: ".1em .35em",
    marginRight: ".4em",
    border: "1px solid var(--code-border, #d9d2c5)",
    borderRadius: "4px",
    background: "var(--code-block-bg, #f7efe4)",
    color: "var(--editor-fg, #292722)",
    cursor: "pointer",
    verticalAlign: "middle",
  },
  ".cm-md-code-language:disabled": { opacity: ".5", cursor: "default" },
  ".cm-md-code-language:focus-visible": {
    outline: "2px solid var(--accent-strong, #9b5c39)",
    outlineOffset: "2px",
  },
  ".cm-md-image-widget": {
    display: "inline-flex",
    maxWidth: "min(100%, 680px)",
    margin: "10px 0 10px 12px",
    verticalAlign: "middle",
    cursor: "pointer",
  },
  ".cm-md-image-widget:focus-visible, .cm-md-complex-widget:focus-visible, .cm-md-table-preview:focus-visible":
    {
      outline: "2px solid var(--accent-strong, #9b5c39)",
      outlineOffset: "3px",
    },
  ".cm-md-image-widget img": {
    display: "block",
    maxWidth: "100%",
    maxHeight: "360px",
    border: "1px solid var(--border, #d5ccbe)",
    borderRadius: "8px",
    backgroundColor: "var(--surface, #fffaf0)",
    objectFit: "contain",
  },
  ".cm-md-image-fallback": {
    padding: "5px 9px",
    border: "1px dashed var(--border-control, #c8bbae)",
    borderRadius: "5px",
    color: "var(--text-soft, #82786d)",
    backgroundColor: "var(--surface, #fffaf0)",
    fontFamily: "Inter, sans-serif",
    fontSize: "12px",
  },
  ".cm-md-complex-widget": {
    display: "inline-flex",
    flexDirection: "column",
    width: "min(calc(100% - 16px), 760px)",
    maxWidth: "760px",
    maxHeight: "520px",
    margin: "10px auto 18px",
    overflow: "auto",
    border: "1px solid var(--border, #d5ccbe)",
    borderRadius: "8px",
    backgroundColor: "var(--surface, #fffaf0)",
    fontFamily: 'Inter, "Noto Sans SC", sans-serif',
    verticalAlign: "top",
    cursor: "pointer",
  },
  ".cm-md-complex-content": {
    display: "block",
    minHeight: "48px",
    padding: "14px 16px",
    textAlign: "center",
  },
  ".cm-md-complex-content svg": {
    display: "block",
    maxWidth: "100%",
    height: "auto",
    margin: "0 auto",
  },
  ".cm-md-complex-widget.cm-md-complex-inline": {
    display: "inline-flex",
    width: "auto",
    maxWidth: "min(100%, 36em)",
    maxHeight: "none",
    margin: "0 .15em",
    border: "0",
    borderRadius: "3px",
    verticalAlign: "middle",
  },
  ".cm-md-complex-inline .cm-md-complex-content": {
    minHeight: "0",
    padding: "0 .18em",
  },
  ".cm-md-complex-inline .cm-md-complex-status": { padding: "2px 4px" },
  ".cm-md-complex-status": {
    display: "block",
    padding: "8px 12px",
    color: "var(--text-soft, #82786d)",
    borderTop: "1px solid var(--border, #d5ccbe)",
    fontSize: "12px",
  },
  ".cm-md-complex-error": {
    color: "var(--notice-fg, #69492f)",
    backgroundColor: "var(--notice-bg, #fff4dd)",
  },
  ".cm-md-table-preview": {
    display: "inline-block",
    whiteSpace: "normal",
    width: "min(100%, 760px)",
    margin: "10px auto 16px",
    overflowX: "auto",
    borderRadius: "6px",
    backgroundColor: "var(--surface, #fffaf0)",
    cursor: "pointer",
    verticalAlign: "top",
  },
  ".cm-md-table-preview td, .cm-md-table-preview th": {
    scrollMargin: "4px",
  },
  ".cm-md-hidden-preview-line": {
    display: "inline-block",
    width: "0",
    overflow: "hidden",
  },
  "&.cm-md-hybrid .cm-line.cm-md-preview-continuation": {
    height: "0",
    minHeight: "0",
    lineHeight: "0",
    padding: "0",
    margin: "0",
    border: "0",
    overflow: "hidden",
  },
  ".cm-md-horizontal-rule-preview": {
    display: "inline-block",
    width: "100%",
    height: "1px",
    margin: "0.85em 0",
    borderTop: "1px solid var(--border-control, #c8bbae)",
    verticalAlign: "middle",
    cursor: "pointer",
  },
  ".cm-md-horizontal-rule-preview:focus-visible": {
    height: "3px",
    outline: "2px solid var(--accent-strong, #9b5c39)",
    outlineOffset: "3px",
  },
  ".cm-md-table-preview table": {
    width: "100%",
    borderCollapse: "collapse",
    fontFamily: 'Inter, "Noto Sans SC", sans-serif',
  },
  ".cm-md-table-preview th, .cm-md-table-preview td": {
    padding: "8px 11px",
    border: "1px solid var(--border, #d5ccbe)",
    textAlign: "left",
  },
  ".cm-md-table-preview td": { maxWidth: "24em" },
  '.cm-md-table-preview [align="center"]': { textAlign: "center" },
  '.cm-md-table-preview [align="right"]': { textAlign: "right" },
  ".cm-md-table-preview th": {
    backgroundColor: "var(--surface-soft, #f5eee3)",
    fontWeight: "700",
  },
  ".cm-md-table-preview p": { margin: "0" },
  ".cm-md-table-tools": {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: "6px",
    padding: "5px",
    justifyContent: "flex-end",
  },
  ".cm-md-table-tools button, .cm-md-table-tools select": {
    font: "12px/1.5 system-ui, sans-serif",
    color: "inherit",
    background: "var(--surface, #fffaf0)",
    border: "1px solid var(--border, #d5ccbe)",
    borderRadius: "4px",
    padding: "2px 5px",
  },
  ".cm-md-table-alignment": {
    display: "inline-flex",
    alignItems: "center",
    gap: "3px",
    font: "12px/1.5 system-ui, sans-serif",
  },
  '.cm-md-table-alignment button[aria-pressed="true"]': {
    background: "var(--active-line, #8d654820)",
    borderColor: "var(--accent-strong, #9b5c39)",
    boxShadow: "inset 0 0 0 1px var(--accent-strong, #9b5c39)",
  },
  '.cm-md-table-alignment button[aria-pressed="mixed"]': {
    borderStyle: "dashed",
    background: "var(--surface-soft, #f5eee3)",
  },
  ".cm-md-table-alignment button:disabled": { opacity: "0.45" },
  ".cm-md-table-body": { display: "block" },
  '.cm-md-table-preview [data-selected="true"]': {
    backgroundColor: "var(--active-line, #8d654820)",
    boxShadow: "inset 0 0 0 2px var(--accent-strong, #9b5c39)",
  },
  ".cm-md-table-selection-status": {
    marginRight: "auto",
    font: "12px/1.5 system-ui, sans-serif",
  },
  ".cm-md-table-move": {
    float: "right",
    border: "0",
    background: "transparent",
    color: "var(--text-muted, #7c6759)",
    padding: "0 3px",
    marginLeft: "4px",
    cursor: "grab",
    font: "12px/1.5 system-ui, sans-serif",
  },
  '.cm-md-table-move[data-table-dragging="true"]': { cursor: "grabbing" },
  ".cm-md-table-preview :is(td, th):has(> .cm-md-table-move):has(> .cm-md-cell-input)":
    {
      position: "relative",
      paddingInlineEnd: "30px",
    },
  ".cm-md-table-preview :has(> .cm-md-cell-input) > .cm-md-table-move": {
    position: "absolute",
    insetInlineEnd: "7px",
    top: "8px",
    marginLeft: "0",
  },
  '.cm-md-table-preview tr[data-table-reorder-target="row"] > td, .cm-md-table-preview [data-table-reorder-target="column"]':
    {
      backgroundColor: "var(--accent-surface, #ead8c9)",
      boxShadow: "inset 0 0 0 1px var(--accent-strong, #9b5c39)",
    },
  ".cm-md-table-preview td:focus-visible, .cm-md-table-preview th:focus-visible":
    {
      outline: "2px solid var(--accent-strong, #9b5c39)",
      outlineOffset: "-2px",
    },
  ".cm-md-cell-input": {
    display: "block",
    boxSizing: "border-box",
    width: "100%",
    minWidth: "3em",
    minHeight: "28px",
    padding: "0",
    margin: "0",
    border: "0",
    resize: "none",
    overflow: "hidden",
    font: "inherit",
    lineHeight: "inherit",
    color: "inherit",
    background: "transparent",
    outline: "2px solid var(--accent-strong, #9b5c39)",
    outlineOffset: "3px",
    whiteSpace: "pre-wrap",
  },
  ".cm-md-extension-preview": {
    display: "inline-block",
    maxWidth: "100%",
    color: "var(--editor-fg, #292722)",
    cursor: "pointer",
    verticalAlign: "middle",
  },
  ".cm-md-preview-leading-bom > .cm-specialChar": { display: "none" },
  ".cm-md-html-preview": {
    maxWidth: "100%",
    cursor: "pointer",
    color: "var(--editor-fg, #292722)",
  },
  ".cm-md-html-block": {
    display: "inline-block",
    width: "min(100%, 760px)",
    margin: "8px 0",
    verticalAlign: "top",
  },
  ".cm-md-html-block > :first-child": { marginTop: "0" },
  ".cm-md-html-block > :last-child": { marginBottom: "0" },
  ".cm-md-html-preview:focus-visible": {
    outline: "2px solid var(--accent-strong, #9b5c39)",
    outlineOffset: "3px",
  },
  ".cm-md-html-rejected": {
    fontFamily: "monospace",
    color: "var(--text-soft, #82786d)",
  },
  ".cm-md-extension-preview:focus-visible": {
    outline: "2px solid var(--accent-strong, #9b5c39)",
    outlineOffset: "3px",
  },
  ".cm-md-extension-front-matter, .cm-md-extension-alert, .cm-md-extension-footnote-definition, .cm-md-extension-toc":
    {
      width: "min(100%, 760px)",
      margin: "8px 0",
    },
  ".cm-md-extension-front-matter pre": {
    margin: "0",
    borderStyle: "dashed",
  },
  ".cm-md-extension-front-matter .md-document-information": {
    padding: "10px 14px",
    border: "1px dashed var(--border, #d5ccbe)",
    borderRadius: "6px",
  },
  ".cm-md-extension-front-matter .md-document-information p": {
    margin: "4px 0",
    overflowWrap: "anywhere",
  },
  ".cm-md-extension-front-matter .md-document-information-title": {
    fontSize: "1.1em",
  },
  ".cm-md-extension-front-matter .md-document-information-label, .cm-md-extension-front-matter .md-document-information-help":
    { fontSize: ".85em", color: "var(--text-muted, #6d675d)" },
  ".cm-md-extension-alert blockquote": { margin: "0" },
  ".cm-md-extension-toc nav": {
    padding: "10px 14px",
    border: "1px solid var(--border, #d5ccbe)",
    borderRadius: "6px",
  },
  ".cm-md-extension-footnote-reference": {
    color: "var(--accent, #8a4e31)",
    fontSize: ".78em",
  },
  ".cm-md-footnote-content": { display: "block", whiteSpace: "normal" },
  ".cm-md-footnote-content p": { margin: "6px 0" },
  ".cm-md-footnote-label + p, .cm-md-footnote-label + .md-preview-block > :first-child":
    { marginTop: "0" },
  ".cm-md-footnote-content > :last-child, .cm-md-footnote-content > .md-preview-block:last-child > :last-child":
    { marginBottom: "0" },
  ".cm-md-footnote-label": {
    display: "block",
    marginBottom: "4px",
    fontSize: ".85em",
    fontWeight: "600",
    overflowWrap: "anywhere",
    userSelect: "none",
  },
  ".cm-md-footnote-content:focus-visible, .cm-md-footnote-return:focus-visible":
    {
      outline: "2px solid var(--accent-strong, #9b5c39)",
      outlineOffset: "3px",
    },
  ".cm-md-footnote-return": {
    display: "inline-block",
    padding: "4px 8px",
    margin: "4px 0",
    border: "1px solid var(--border, #d5ccbe)",
    borderRadius: "4px",
    background: "var(--surface, #faf7f0)",
    color: "var(--accent, #8a4e31)",
    font: "inherit",
    cursor: "pointer",
    minHeight: "28px",
  },
});

export function createEditorModeExtension(
  mode: EditorMode,
  complexRenderers: ComplexBlockRenderers = {},
  profile: MarkdownProfile = defaultMarkdownProfile,
  resolveImageSource?: ImageSourceResolver,
): Extension {
  if (mode === "source") return [];

  return [
    pointerSelectionRendering,
    previewCellState,
    tableBlockDecorations,
    selectionDeletion,
    writingParagraphBreaks,
    selectionInput,
    selectionTyping,
    selectionInputEnabled.of(true),
    EditorView.editorAttributes.of({ class: "cm-md-hybrid" }),
    createProgressiveRenderingPlugin(
      complexRenderers,
      profile,
      resolveImageSource,
    ),
    progressiveRenderingTheme,
  ];
}
