import {
  Renderer,
  Tokenizer,
  Lexer,
  type MarkedExtension,
  type Token,
  type Tokens,
} from "marked";

import { defaultMarkdownProfile, type MarkdownProfile } from "./profile.js";
import { findDocumentInformationHeader } from "./document-information.js";
import { tokenizeSetextHeading } from "./setext-tokenizer.js";
import { highlightEnd } from "./highlight.js";
import { readDelimitedScript } from "./script-delimiters.js";

export type MarkdownExtensionKind =
  | "front-matter"
  | "toc"
  | "alert"
  | "footnote-definition"
  | "footnote-reference"
  | "inline-math"
  | "block-math"
  | "mermaid";

export type MarkdownAlertKind =
  "note" | "tip" | "important" | "warning" | "caution";

export interface MarkdownExtensionRange {
  readonly kind: MarkdownExtensionKind;
  readonly from: number;
  readonly to: number;
  readonly source: string;
  readonly content?: string;
  readonly identifier?: string;
  readonly alertKind?: MarkdownAlertKind;
}

interface SourceLine {
  readonly from: number;
  readonly to: number;
  readonly end: number;
  readonly text: string;
}

interface HeadingEntry {
  readonly depth: number;
  readonly label: string;
  readonly id: string;
  readonly legacyId?: string;
}

interface FootnoteDefinition {
  readonly identifier: string;
  readonly tokens: Token[];
  number?: number;
  html?: string;
  references: number;
}

interface ProfileToken extends Tokens.Generic {
  text?: string;
  identifier?: string;
  alertKind?: MarkdownAlertKind;
}

const alertLabels: Readonly<Record<MarkdownAlertKind, string>> = {
  note: "Note",
  tip: "Tip",
  important: "Important",
  warning: "Warning",
  caution: "Caution",
};

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function sourceLines(source: string): SourceLine[] {
  const lines: SourceLine[] = [];
  // Only these lines can introduce an extension, heading or inline marker.
  // Keep canonical offsets, including skipped ordinary lines and CRLF input.
  const candidates = /^ {0,3}(?:[#`~>]|---|\.\.\.)|[$[]/gm;
  for (let match; (match = candidates.exec(source));) {
    const from = source.lastIndexOf("\n", match.index - 1) + 1;
    const newline = source.indexOf("\n", match.index);
    const end = newline === -1 ? source.length : newline + 1;
    let to = newline === -1 ? source.length : newline;
    if (to > from && source[to - 1] === "\r") to -= 1;
    lines.push({ from, to, end, text: source.slice(from, to) });
    candidates.lastIndex = end;
  }
  return lines;
}

/** Read one definition without swallowing the blank separator before later prose. */
function readFootnoteDefinition(source: string, from = 0) {
  const lineAt = (start: number): SourceLine => {
    const newline = source.indexOf("\n", start);
    const end = newline < 0 ? source.length : newline + 1;
    let to = newline < 0 ? source.length : newline;
    if (to > start && source[to - 1] === "\r") to--;
    return { from: start, to, end, text: source.slice(start, to) };
  };
  let last = lineAt(from);
  const opening = /^ {0,3}\[\^([^\]\s]+)\]:[ \t]*(.*)$/u.exec(last.text);
  if (!opening) return null;
  const content = [opening[2] ?? ""];
  let cursor = last.end;
  while (cursor < source.length) {
    let line = lineAt(cursor);
    if (/^[ \t]*$/u.test(line.text) && !/^(?: {2,}|\t)/u.test(line.text)) {
      const blanks: SourceLine[] = [];
      while (line.from < source.length && /^[ \t]*$/u.test(line.text)) {
        blanks.push(line);
        if (line.end === source.length) break;
        line = lineAt(line.end);
      }
      if (/^[ \t]*$/u.test(line.text) || !/^(?: {2,}|\t)/u.test(line.text))
        break;
      content.push(...blanks.map(() => ""));
    }
    if (!/^(?: {2,}|\t)/u.test(line.text)) break;
    content.push(line.text.replace(/^(?: {2,4}|\t)/u, ""));
    last = line;
    cursor = line.end;
  }
  return {
    identifier: opening[1]!,
    content: content.join("\n"),
    to: last.to,
    end: last.end,
  };
}

/** Treat real line-break tags as whitespace, preserving code and escaped tags. */
export function normalizeMarkdownHeadingBreaks(value: string): string {
  if (!/<br\b/iu.test(value)) return value;
  const edits: { from: number; to: number }[] = [];
  const stack = [{ tokens: Lexer.lexInline(value), raw: value, from: 0 }];
  while (stack.length) {
    const group = stack.pop()!;
    let cursor = 0;
    for (const token of group.tokens) {
      const at = group.raw.indexOf(token.raw, cursor);
      if (at < 0) return value;
      cursor = at + token.raw.length;
      if (token.type === "html" && /^<br(?=[\s/>])/iu.test(token.raw)) {
        let from = group.from + at,
          to = group.from + cursor;
        while (from > 0 && /[ \t]/u.test(value[from - 1]!)) from--;
        while (to < value.length && /[ \t]/u.test(value[to]!)) to++;
        edits.push({ from, to });
      } else if ("tokens" in token && token.tokens?.length)
        stack.push({
          tokens: token.tokens,
          raw: token.raw,
          from: group.from + at,
        });
    }
  }
  const merged: { from: number; to: number }[] = [];
  for (const edit of edits.sort((a, b) => a.from - b.from)) {
    const last = merged.at(-1);
    if (last && edit.from <= last.to) last.to = Math.max(last.to, edit.to);
    else merged.push({ ...edit });
  }
  const parts: string[] = [];
  let cursor = 0;
  for (const edit of merged) {
    parts.push(value.slice(cursor, edit.from), " ");
    cursor = edit.to;
  }
  return parts.join("") + value.slice(cursor);
}

export function markdownHeadingLabel(value: string): string {
  return value
    .replaceAll(/!\[(.*?)\]\([^)]*\)/gu, "$1")
    .replaceAll(/\[(.+?)\]\([^)]*\)/gu, "$1")
    .replaceAll(/[`*_~]/gu, "")
    .replaceAll(/\\([-\\`*{}[\]()#+.!_>])/gu, "$1")
    .trim();
}

export function createMarkdownHeadingSlug(value: string): string {
  return headingSlugFromText(markdownHeadingLabel(value));
}

function headingSlugFromText(value: string): string {
  const normalized = value
    .normalize("NFKC")
    .toLocaleLowerCase()
    .replaceAll(/[^\p{Letter}\p{Number}]+/gu, "-")
    .replaceAll(/^-+|-+$/gu, "");
  return normalized || "section";
}

export function allocateMarkdownHeadingName(
  base: string,
  canonicalNames: ReadonlySet<string>,
  occupied: Set<string>,
  counts: Map<string, number>,
): string {
  let duplicate = counts.get(base) ?? 0;
  let name: string;
  do {
    name = duplicate === 0 ? base : `${base}-${duplicate + 1}`;
    duplicate++;
  } while (occupied.has(name) || (duplicate > 1 && canonicalNames.has(name)));
  counts.set(base, duplicate);
  occupied.add(name);
  return name;
}

function createHeadingRegistry() {
  interface Descriptor {
    readonly token: Tokens.Heading;
    readonly atx: boolean;
    entry?: HeadingEntry;
  }
  let lexer: Lexer | undefined;
  let descriptors = new WeakMap<Tokens.Heading, Descriptor>();
  let roots: Descriptor[] = [];
  let entries: HeadingEntry[] = [];
  let prepared = false;
  const counts = new Map<string, number>();
  const legacyCounts = new Map<string, number>();
  const canonicalNames = new Set<string>();
  const occupied = new Set<string>();
  const plan = (descriptor: Descriptor) => {
    const raw = descriptor.token.text;
    const normalized = normalizeMarkdownHeadingBreaks(raw);
    const label = markdownHeadingLabel(normalized);
    const base = headingSlugFromText(label);
    const rawText = normalized === raw ? label : markdownHeadingLabel(raw);
    // ATX aliases retain the older second stripping pass. Setext aliases use
    // the original fallback rule; equivalent text reuses its complete slug.
    const legacyText = descriptor.atx ? markdownHeadingLabel(rawText) : rawText;
    const baseId = `md-heading-${base}`;
    const legacyBaseId =
      legacyText === label
        ? baseId
        : `md-heading-${headingSlugFromText(legacyText)}`;
    return { descriptor, label, baseId, legacyBaseId };
  };
  const allocate = (base: string) =>
    allocateMarkdownHeadingName(base, canonicalNames, occupied, counts);
  const alias = (base: string, canonical: string) => {
    const duplicate = legacyCounts.get(base) ?? 0;
    legacyCounts.set(base, duplicate + 1);
    const id = duplicate === 0 ? base : `${base}-${duplicate + 1}`;
    if (id === canonical || occupied.has(id)) return undefined;
    occupied.add(id);
    return id;
  };
  const prepare = () => {
    if (prepared) return;
    prepared = true;
    const plans = roots.map(plan);
    for (const item of plans) canonicalNames.add(item.baseId);
    const canonical = plans.map((item) => ({
      ...item,
      id: allocate(item.baseId),
    }));
    entries = canonical.map((item) => {
      const legacyId = alias(item.legacyBaseId, item.id);
      const entry: HeadingEntry = {
        depth: item.descriptor.token.depth,
        label: item.label,
        id: item.id,
        ...(legacyId === undefined ? {} : { legacyId }),
      };
      item.descriptor.entry = entry;
      return entry;
    });
  };
  return {
    begin(next: Lexer) {
      if (lexer === next) return false;
      lexer = next;
      descriptors = new WeakMap();
      roots = [];
      entries = [];
      prepared = false;
      counts.clear();
      legacyCounts.clear();
      canonicalNames.clear();
      occupied.clear();
      return true;
    },
    register(token: Tokens.Heading, atx: boolean, note: boolean) {
      const descriptor: Descriptor = { token, atx };
      descriptors.set(token, descriptor);
      if (!note) roots.push(descriptor);
    },
    list() {
      prepare();
      return entries;
    },
    read(token: Tokens.Heading) {
      prepare();
      const descriptor: Descriptor = descriptors.get(token) ?? {
        token,
        atx: /^ {0,3}#{1,6}(?:[ \t]|$)/u.test(token.raw),
      };
      if (descriptor.entry !== undefined) return descriptor.entry;
      // Notes render after the body and may be unreachable. Allocate their
      // headings only when rendered, without consuming body TOC identities.
      const item = plan(descriptor);
      const id = allocate(item.baseId);
      const legacyId = alias(item.legacyBaseId, id);
      const entry: HeadingEntry = {
        depth: token.depth,
        label: item.label,
        id,
        ...(legacyId === undefined ? {} : { legacyId }),
      };
      descriptor.entry = entry;
      descriptors.set(token, descriptor);
      return entry;
    },
  };
}

function rangeContains(
  ranges: readonly { from: number; to: number }[],
  from: number,
  to: number,
): boolean {
  let low = 0;
  let high = ranges.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (ranges[middle]!.to <= from) low = middle + 1;
    else high = middle;
  }
  return low < ranges.length && ranges[low]!.from < to;
}

function footnoteKey(identifier: string): string {
  return identifier.normalize("NFKC").toLocaleLowerCase();
}

function safeFootnoteId(identifier: string): string {
  return [...footnoteKey(identifier)]
    .map((character) =>
      /[a-z0-9_-]/u.test(character)
        ? character
        : `u${character.codePointAt(0)?.toString(16) ?? "0"}`,
    )
    .join("-");
}

/**
 * Derives non-standard Markdown constructs without changing the canonical text.
 * The returned offsets always refer to the original source, including CRLF input.
 */
export function collectMarkdownExtensionRanges(
  source: string,
  profile: MarkdownProfile = defaultMarkdownProfile,
): MarkdownExtensionRange[] {
  const lines = sourceLines(source);
  const ranges: MarkdownExtensionRange[] = [];
  const fencedRanges: MarkdownExtensionRange[] = [];
  const header = profile.features.frontMatter
    ? findDocumentInformationHeader(source)
    : null;
  if (header) {
    const closing = lines.find((line) => line.from === header.bodyTo)!;
    ranges.push({
      kind: "front-matter",
      from: 0,
      to: closing.to,
      source: source.slice(0, closing.to),
      content: source.slice(header.bodyFrom, header.bodyTo),
    });
  }

  let coveredUntil = header ? ranges[0]!.to : 0;
  const addBlock = (range: MarkdownExtensionRange) => {
    ranges.push(range);
    coveredUntil = range.to;
  };
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (line === undefined) continue;
    if (header && line.from < header.to) continue;
    const opening = /^ {0,3}(`{3,}|~{3,})[ \t]*([^ \t]*)[^\r\n]*$/u.exec(
      line.text,
    );
    if (opening === null) continue;
    const marker = opening[1]?.[0] ?? "`";
    const markerLength = opening[1]?.length ?? 3;
    let closingIndex = index + 1;
    while (closingIndex < lines.length) {
      const closing = lines[closingIndex];
      if (
        closing !== undefined &&
        new RegExp(
          `^ {0,3}${marker === "`" ? "`" : "~"}{${markerLength},}[ \\t]*$`,
          "u",
        ).test(closing.text)
      ) {
        break;
      }
      closingIndex += 1;
    }
    const finalLine = lines[Math.min(closingIndex, lines.length - 1)] ?? line;
    const to = closingIndex < lines.length ? finalLine.to : source.length;
    const contentFrom = line.end;
    const contentTo =
      closingIndex < lines.length ? finalLine.from : source.length;
    const language = (opening[2] ?? "").toLocaleLowerCase();
    const kind =
      profile.features.mermaid && language === "mermaid"
        ? "mermaid"
        : profile.features.blockMath &&
            (language === "math" || language === "katex")
          ? "block-math"
          : null;
    fencedRanges.push({
      kind: kind ?? "mermaid",
      from: line.from,
      to,
      source: source.slice(line.from, to),
      content: source.slice(contentFrom, contentTo).replace(/\r?\n$/u, ""),
    });
    if (kind !== null) ranges.push(fencedRanges.at(-1)!);
    index = closingIndex;
  }

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (
      line === undefined ||
      rangeContains(fencedRanges, line.from, line.to) ||
      line.from < coveredUntil
    ) {
      continue;
    }

    if (profile.features.blockMath) {
      const singleMath = /^ {0,3}\$\$[ \t]*(.+?)[ \t]*\$\$[ \t]*$/u.exec(
        line.text,
      );
      if (singleMath !== null) {
        addBlock({
          kind: "block-math",
          from: line.from,
          to: line.to,
          source: source.slice(line.from, line.to),
          content: singleMath[1] ?? "",
        });
        continue;
      }
      if (/^ {0,3}\$\$[ \t]*$/u.test(line.text)) {
        let closingIndex = index + 1;
        while (
          closingIndex < lines.length &&
          !/^ {0,3}\$\$[ \t]*$/u.test(lines[closingIndex]!.text)
        )
          closingIndex++;
        if (closingIndex < lines.length) {
          const closing = lines[closingIndex]!;
          addBlock({
            kind: "block-math",
            from: line.from,
            to: closing.to,
            source: source.slice(line.from, closing.to),
            content: source
              .slice(line.end, closing.from)
              .replace(/\r?\n$/u, ""),
          });
          index = closingIndex;
          continue;
        }
      }
    }

    if (
      profile.features.tableOfContents &&
      /^ {0,3}\[toc\][ \t]*$/iu.test(line.text)
    ) {
      addBlock({
        kind: "toc",
        from: line.from,
        to: line.to,
        source: source.slice(line.from, line.to),
      });
      continue;
    }

    if (profile.features.alerts) {
      const alert =
        /^ {0,3}>[ \t]*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*(?:\r?\n)?$/iu.exec(
          line.text,
        );
      if (alert !== null) {
        let finalIndex = index;
        while (
          finalIndex + 1 < lines.length &&
          lines[finalIndex]!.end === lines[finalIndex + 1]!.from &&
          /^ {0,3}>/u.test(lines[finalIndex + 1]?.text ?? "")
        ) {
          finalIndex += 1;
        }
        const finalLine = lines[finalIndex]!;
        const alertKind = (
          alert[1] ?? "note"
        ).toLocaleLowerCase() as MarkdownAlertKind;
        const body = lines
          .slice(index + 1, finalIndex + 1)
          .map((candidate) => candidate.text.replace(/^ {0,3}>[ \t]?/u, ""))
          .join("\n");
        addBlock({
          kind: "alert",
          alertKind,
          from: line.from,
          to: finalLine.to,
          source: source.slice(line.from, finalLine.to),
          content: body,
        });
        index = finalIndex;
        continue;
      }
    }

    if (profile.features.footnotes) {
      const definition = readFootnoteDefinition(source, line.from);
      if (definition !== null) {
        addBlock({
          kind: "footnote-definition",
          identifier: definition.identifier,
          from: line.from,
          to: definition.to,
          source: source.slice(line.from, definition.to),
          content: definition.content,
        });
        while (
          index + 1 < lines.length &&
          lines[index + 1]!.from < definition.end
        )
          index++;
      }
    }
  }

  const blocks: { from: number; to: number }[] = [];
  for (const range of [...fencedRanges, ...ranges].sort(
    (a, b) => a.from - b.from || a.to - b.to,
  )) {
    const last = blocks.at(-1);
    if (last && range.from < last.to) last.to = Math.max(last.to, range.to);
    else blocks.push({ from: range.from, to: range.to });
  }
  const markers = /[\\`$[]/gu;
  for (const line of lines) {
    if (rangeContains(blocks, line.from, line.to)) {
      continue;
    }
    let codeMarkerLength = 0;
    markers.lastIndex = 0;
    for (let marker; (marker = markers.exec(line.text));) {
      const offset = marker.index;
      const character = line.text[offset];
      if (character === "\\") {
        markers.lastIndex = offset + 2;
        continue;
      }
      if (character === "`") {
        let length = 1;
        while (line.text[offset + length] === "`") length += 1;
        codeMarkerLength = codeMarkerLength === length ? 0 : length;
        markers.lastIndex = offset + length;
        continue;
      }
      if (codeMarkerLength !== 0) continue;

      if (profile.features.footnotes && line.text.startsWith("[^", offset)) {
        const reference = /^\[\^([^\]\s]+)\]/u.exec(line.text.slice(offset));
        if (reference !== null) {
          const raw = reference[0];
          ranges.push({
            kind: "footnote-reference",
            identifier: reference[1],
            from: line.from + offset,
            to: line.from + offset + raw.length,
            source: raw,
          });
          markers.lastIndex = offset + raw.length;
          continue;
        }
      }

      if (
        profile.features.inlineMath &&
        character === "$" &&
        line.text[offset + 1] !== "$"
      ) {
        const math = /^\$(?!\$)(?!\s)((?:\\.|[^\\$])+?)(?<!\s)\$(?!\$)/u.exec(
          line.text.slice(offset),
        );
        if (math !== null) {
          ranges.push({
            kind: "inline-math",
            from: line.from + offset,
            to: line.from + offset + math[0].length,
            source: math[0],
            content: math[1] ?? "",
          });
          markers.lastIndex = offset + math[0].length;
        }
      }
    }
  }

  return ranges.sort(
    (left, right) => left.from - right.from || left.to - right.to,
  );
}

function tocHtml(headings: readonly HeadingEntry[]): string {
  if (headings.length === 0) {
    return '<nav class="md-toc"><p>暂无标题</p></nav>';
  }
  return `<nav class="md-toc"><ol>${headings
    .map(
      (heading) =>
        `<li class="md-toc-level-${heading.depth}"><a href="#${escapeHtml(heading.id)}">${escapeHtml(heading.label)}</a></li>`,
    )
    .join("")}</ol></nav>`;
}

interface BlockStartHintDefinition {
  readonly markers: readonly string[];
  readonly pattern: RegExp;
}

/** Marked needs the earliest enabled boundary, regardless of its tokenizer. */
function createBlockStartHint(
  definitions: readonly BlockStartHintDefinition[],
) {
  return (source: string): number | undefined => {
    const candidates = /\[[tT^]|>|\$\$/g;
    for (let match; (match = candidates.exec(source));) {
      const marker = match[0];
      const definition = definitions.find((entry) =>
        entry.markers.includes(marker),
      );
      if (definition === undefined) continue;
      const position = match.index;
      let line = position;
      for (
        let spaces = 0;
        spaces < 3 && line > 0 && source.charCodeAt(line - 1) === 32;
        spaces++
      )
        line--;
      if (
        line > 0 &&
        source.charCodeAt(line - 1) === 10 &&
        definition.pattern.test(source.slice(line - 1))
      )
        return line;

      // A later marker on this line cannot follow only zero to three spaces.
      const newline = source.indexOf("\n", position);
      if (newline < 0) return undefined;
      candidates.lastIndex = newline + 1;
    }
    return undefined;
  };
}

/** Creates a fresh, render-scoped Marked extension for the selected profile. */
export function createMarkdownMarkedExtension(
  _source: string,
  profile: MarkdownProfile = defaultMarkdownProfile,
  decorateCode?: (
    html: string,
    text: string,
    language?: string,
    block?: boolean,
  ) => string,
  renderFrontMatter?: () => string | undefined,
): MarkedExtension {
  const extensions: NonNullable<MarkedExtension["extensions"]> = [];
  const blockStartDefinitions: BlockStartHintDefinition[] = [];
  const blockStartHint = createBlockStartHint(blockStartDefinitions);
  const registerBlockStartHint = (
    markers: readonly string[],
    pattern: RegExp,
  ) => {
    blockStartDefinitions.push({ markers, pattern });
    return blockStartDefinitions.length === 1 ? blockStartHint : undefined;
  };
  const headings = createHeadingRegistry();
  const footnotes = new Map<string, FootnoteDefinition>();
  const footnoteOrder: FootnoteDefinition[] = [];
  let renderFootnote: ((tokens: Token[]) => string) | undefined;
  let noteDepth = 0;
  const beginLexer = (lexer: Lexer) => {
    if (!headings.begin(lexer)) return;
    footnotes.clear();
    footnoteOrder.length = 0;
    renderFootnote = undefined;
    noteDepth = 0;
  };

  extensions.push({
    name: "mdHighlight",
    level: "inline",
    start(source) {
      return /(?<!=)==(?!=|\s|$)/u.exec(source)?.index;
    },
    tokenizer(source, tokens) {
      if (
        tokens.at(-1)?.raw.endsWith("=") &&
        !tokens.at(-1)?.raw.endsWith("\\=")
      )
        return undefined;
      const end = highlightEnd(source, 0);
      return end < 0
        ? undefined
        : {
            type: "mdHighlight",
            raw: source.slice(0, end),
            tokens: this.lexer.inlineTokens(source.slice(2, end - 2)),
          };
    },
    renderer(token) {
      return `<mark>${this.parser.parseInline(token.tokens ?? [])}</mark>`;
    },
  });

  if (profile.features.scriptDelimiters) {
    extensions.push({
      name: "mdDelimitedScript",
      level: "inline",
      start(source) {
        return /(?<!\^)\^(?!\^|\s|$)|(?<!~)~(?!~|\s|$)/u.exec(source)?.index;
      },
      tokenizer(source, tokens) {
        const previous = tokens.at(-1);
        if (previous?.type === "text" && previous.raw.endsWith(source[0] ?? ""))
          return undefined;
        const script = readDelimitedScript(source, 0);
        if (!script) return undefined;
        let text = "";
        let start = 1;
        for (const escape of script.escapes) {
          text += source.slice(start, escape);
          start = escape + 1;
        }
        text += source.slice(start, script.to - 1);
        return {
          type: "mdDelimitedScript",
          raw: source.slice(0, script.to),
          text,
        };
      },
      renderer(token) {
        const tag = token.raw[0] === "^" ? "sup" : "sub";
        return `<${tag}>${escapeHtml(String(token.text))}</${tag}>`;
      },
    });
  }

  if (profile.features.frontMatter) {
    extensions.push({
      name: "mdFrontMatter",
      level: "block",
      tokenizer(src, tokens) {
        beginLexer(this.lexer);
        if (tokens.length !== 0) return undefined;
        const header = findDocumentInformationHeader(src);
        if (header === null) return undefined;
        return {
          type: "mdFrontMatter",
          raw: src.slice(0, header.to),
          text: src
            .slice(header.bodyFrom, header.bodyTo)
            .replace(/\r?\n$/u, ""),
        };
      },
      renderer(token) {
        const profileToken = token as ProfileToken;
        const documentInformation = renderFrontMatter?.();
        if (documentInformation !== undefined) return documentInformation;
        return `<pre class="md-front-matter"><code class="language-yaml">${escapeHtml(profileToken.text ?? "")}</code></pre>`;
      },
    });
  }

  if (profile.features.tableOfContents) {
    extensions.push({
      name: "mdTableOfContents",
      level: "block",
      start: registerBlockStartHint(
        ["[t", "[T"],
        /^\n {0,3}\[toc\][ \t]*(?:\r?\n|$)/iu,
      ),
      tokenizer(src) {
        beginLexer(this.lexer);
        const match = /^ {0,3}\[toc\][ \t]*(?:\r?\n|$)/iu.exec(src);
        return match === null
          ? undefined
          : { type: "mdTableOfContents", raw: match[0] };
      },
      renderer() {
        return tocHtml(headings.list());
      },
    });
  }

  if (profile.features.alerts) {
    extensions.push({
      name: "mdAlert",
      level: "block",
      start: registerBlockStartHint(
        [">"],
        /^\n {0,3}>[ \t]*\[!(?:NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/iu,
      ),
      tokenizer(src) {
        const match =
          /^( {0,3}>[ \t]*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*(?:\r?\n|$))((?: {0,3}>[^\r\n]*(?:\r?\n|$))*)/iu.exec(
            src,
          );
        if (match === null) return undefined;
        const text = (match[3] ?? "")
          .split(/\r?\n/u)
          .map((line) => line.replace(/^ {0,3}>[ \t]?/u, ""))
          .join("\n")
          .replace(/\n$/u, "");
        const tokens: Token[] = [];
        this.lexer.blockTokens(text, tokens);
        return {
          type: "mdAlert",
          raw: match[0],
          alertKind: (match[2] ?? "note").toLocaleLowerCase(),
          tokens,
        };
      },
      renderer(token) {
        const profileToken = token as ProfileToken;
        const kind = profileToken.alertKind ?? "note";
        return `<blockquote class="md-alert md-alert-${kind}"><p class="md-alert-title">${alertLabels[kind]}</p>${this.parser.parse(profileToken.tokens ?? [])}</blockquote>`;
      },
      childTokens: ["tokens"],
    });
  }

  if (profile.features.footnotes) {
    extensions.push(
      {
        name: "mdFootnoteDefinition",
        level: "block",
        start: registerBlockStartHint(["[^"], /^\n {0,3}\[\^[^\]\s]+\]:/u),
        tokenizer(src) {
          beginLexer(this.lexer);
          const definitionSource = readFootnoteDefinition(src);
          if (definitionSource === null) return undefined;
          const identifier = definitionSource.identifier;
          const text = definitionSource.content;
          const tokens: Token[] = [];
          const key = footnoteKey(identifier);
          if (!footnotes.has(key)) {
            const definition: FootnoteDefinition = {
              identifier,
              tokens,
              references: 0,
            };
            footnotes.set(key, definition);
            noteDepth++;
            try {
              this.lexer.blockTokens(text, tokens);
            } finally {
              noteDepth--;
            }
          }
          return {
            type: "mdFootnoteDefinition",
            raw: src.slice(0, definitionSource.end),
            identifier,
            tokens,
          };
        },
        renderer() {
          // Render only reachable notes, after references in the main body.
          return "";
        },
        childTokens: ["tokens"],
      },
      {
        name: "mdFootnoteReference",
        level: "inline",
        start(src) {
          const index = src.indexOf("[^");
          return index < 0 ? undefined : index;
        },
        tokenizer(src) {
          beginLexer(this.lexer);
          if (this.lexer.state.inLink) return undefined;
          const match = /^\[\^([^\]\s]+)\]/u.exec(src);
          return match === null
            ? undefined
            : {
                type: "mdFootnoteReference",
                raw: match[0],
                identifier: match[1] ?? "",
              };
        },
        renderer(token) {
          const profileToken = token as ProfileToken;
          const identifier = profileToken.identifier ?? "";
          const definition = footnotes.get(footnoteKey(identifier));
          if (definition === undefined) return escapeHtml(profileToken.raw);
          if (definition.number === undefined) {
            definition.number = footnoteOrder.length + 1;
            footnoteOrder.push(definition);
          }
          renderFootnote ??= (tokens) => this.parser.parse(tokens);
          definition.references += 1;
          const suffix =
            definition.references === 1 ? "" : `-${definition.references}`;
          const id = safeFootnoteId(definition.identifier);
          return `<sup class="md-footnote-ref" id="md-footnote-ref-${id}${suffix}"><a href="#md-footnote-${id}">${definition.number}</a></sup>`;
        },
      },
    );
  }

  if (profile.features.blockMath) {
    extensions.push({
      name: "mdBlockMath",
      level: "block",
      start: registerBlockStartHint(["$$"], /^\n {0,3}\$\$/u),
      tokenizer(src) {
        const multiline =
          /^ {0,3}\$\$[ \t]*\r?\n([\s\S]*?)\r?\n {0,3}\$\$[ \t]*(?:\r?\n|$)/u.exec(
            src,
          );
        const single =
          /^ {0,3}\$\$[ \t]*(.+?)[ \t]*\$\$[ \t]*(?:\r?\n|$)/u.exec(src);
        const match = multiline ?? single;
        return match === null
          ? undefined
          : { type: "mdBlockMath", raw: match[0], text: match[1] ?? "" };
      },
      renderer(token) {
        const profileToken = token as ProfileToken;
        return `<div class="md-math md-math-block"><code>${escapeHtml(profileToken.text ?? "")}</code></div>`;
      },
    });
  }

  if (profile.features.inlineMath) {
    extensions.push({
      name: "mdInlineMath",
      level: "inline",
      start(src) {
        const index = src.indexOf("$");
        return index < 0 ? undefined : index;
      },
      tokenizer(src) {
        const match =
          /^\$(?!\$)(?!\s)((?:\\.|[^\\$\r\n])+?)(?<!\s)\$(?!\$)/u.exec(src);
        return match === null
          ? undefined
          : { type: "mdInlineMath", raw: match[0], text: match[1] ?? "" };
      },
      renderer(token) {
        const profileToken = token as ProfileToken;
        return `<span class="md-math md-math-inline"><code>${escapeHtml(profileToken.text ?? "")}</code></span>`;
      },
    });
  }

  return {
    extensions,
    tokenizer: {
      ...(profile.features.scriptDelimiters
        ? {
            del(source: string) {
              // Bare single tildes belong to the script extension here.
              return source.startsWith("~~") ? false : undefined;
            },
          }
        : {}),
      heading(source) {
        beginLexer(this.lexer);
        const token = Tokenizer.prototype.heading.call(this, source);
        if (token) headings.register(token, true, noteDepth > 0);
        return token;
      },
      lheading(source) {
        beginLexer(this.lexer);
        let token = tokenizeSetextHeading.call(this, source);
        if (token === false)
          token = Tokenizer.prototype.lheading.call(this, source);
        if (token) headings.register(token, false, noteDepth > 0);
        return token;
      },
      table(source) {
        const from = source.indexOf("\n") + 1;
        if (from === 0) return false;
        const next = source.indexOf("\n", from);
        const to = next < 0 ? source.length : next;
        const delimiter = source.slice(from, to);
        if (!delimiter.includes("\t") || !/^[ \t|:-]+$/u.test(delimiter))
          return false;
        // Marked's table rule accepts space padding but rejects Tab padding
        // recognized by the editor. Adapt only this delimiter candidate at
        // the table-tokenizer boundary, never literal code or cell content.
        const normalized =
          source.slice(0, from) +
          delimiter.replaceAll("\t", " ") +
          source.slice(to);
        const token = Tokenizer.prototype.table.call(this, normalized);
        if (!token) return false;
        // Tabs and spaces have equal UTF-16 length. Keep original raw text so
        // source maps, later tokens and reference resolution retain offsets.
        token.raw = source.slice(0, token.raw.length);
        return token;
      },
    },
    renderer: {
      heading(token: Tokens.Heading) {
        const rendered = this.parser.parseInline(token.tokens);
        const { id, legacyId } = headings.read(token);
        const alias = legacyId
          ? `<span id="${escapeHtml(legacyId)}"></span>`
          : "";
        return `<h${token.depth} id="${escapeHtml(id)}">${alias}${rendered}</h${token.depth}>`;
      },
      code(token: Tokens.Code) {
        const language = token.lang
          ?.trim()
          .split(/\s+/u)[0]
          ?.toLocaleLowerCase();
        if (profile.features.mermaid && language === "mermaid") {
          return `<pre class="md-diagram md-diagram-mermaid"><code class="language-mermaid">${escapeHtml(token.text)}</code></pre>`;
        }
        if (
          profile.features.blockMath &&
          (language === "math" || language === "katex")
        ) {
          return `<div class="md-math md-math-block"><code>${escapeHtml(token.text)}</code></div>`;
        }
        return decorateCode === undefined
          ? false
          : decorateCode(
              new Renderer().code.call(this, token),
              token.text,
              token.lang,
              true,
            );
      },
      codespan(token: Tokens.Codespan) {
        return decorateCode === undefined
          ? false
          : decorateCode(new Renderer().codespan.call(this, token), token.text);
      },
    },
    hooks: {
      postprocess(html) {
        if (!profile.features.footnotes || footnoteOrder.length === 0) {
          return html;
        }
        // Parsing a reachable note can enqueue another one. Each definition is
        // enqueued once, so shared, forward and cyclic links remain bounded.
        for (const definition of footnoteOrder) {
          definition.html = renderFootnote?.(definition.tokens) ?? "";
        }
        const items = footnoteOrder
          .filter((definition) => definition.references > 0)
          .map((definition) => {
            const id = safeFootnoteId(definition.identifier);
            const backlinks = Array.from(
              { length: definition.references },
              (_, index) => {
                const suffix = index === 0 ? "" : `-${index + 1}`;
                return `<a class="md-footnote-backref" href="#md-footnote-ref-${id}${suffix}" title="返回正文">↩</a>`;
              },
            ).join(" ");
            return `<li id="md-footnote-${id}">${definition.html ?? ""}${backlinks}</li>`;
          })
          .join("");
        return items === ""
          ? html
          : `${html}<section class="md-footnotes"><hr><ol>${items}</ol></section>`;
      },
    },
  };
}
