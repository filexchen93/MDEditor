import { syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import { collectContainerLines } from "./container-presentation.js";
import {
  editingMarkdownProfile,
  protectedMathRanges,
} from "./editing-context.js";

export interface FootnoteMarker {
  readonly from: number;
  readonly to: number;
  readonly identifier: string;
  readonly kind: "reference" | "definition-label";
}
type Tree = ReturnType<typeof syntaxTree>;
interface MarkerEntry {
  readonly tree: Tree;
  readonly markers: readonly FootnoteMarker[];
}
const cache = new WeakMap<EditorState, Map<string, MarkerEntry>>();
const frontMatter = new WeakMap<EditorState, number>();

export function startsWithFootnoteReference(
  state: EditorState,
  node: Tree["topNode"],
): boolean {
  return (
    state.facet(editingMarkdownProfile).features.footnotes &&
    node.name === "Link" &&
    /^\[\^([^\]\s]+)\]/u.test(state.doc.sliceString(node.from, node.to))
  );
}

const literalParents = new Set([
  "FencedCode",
  "CodeBlock",
  "InlineCode",
  "HTMLBlock",
  "CommentBlock",
  "ProcessingInstructionBlock",
  "HTMLTag",
  "Image",
  "URL",
  "LinkTitle",
  "Autolink",
]);

/** Ancestor-only context test, safe for visible decoration candidates. */
export function isFootnoteLiteralContext(
  state: EditorState,
  at: number,
  tree = syntaxTree(state),
): boolean {
  for (let node = tree.resolve(at, 1); node; node = node.parent!) {
    if (node.name === "Link" && !startsWithFootnoteReference(state, node))
      return true;
    const suffix =
      ["URL", "LinkTitle"].includes(node.name) &&
      node.parent &&
      startsWithFootnoteReference(state, node.parent);
    if (!suffix && literalParents.has(node.name)) return true;
  }
  return false;
}

function frontMatterEnd(state: EditorState) {
  const cached = frontMatter.get(state);
  if (cached !== undefined) return cached;
  let end = -1;
  if (
    state.facet(editingMarkdownProfile).features.frontMatter &&
    state.doc.line(1).text === "---"
  ) {
    for (let number = 2; number <= state.doc.lines; number++) {
      const line = state.doc.line(number);
      if (/^(?:---|\.\.\.)[ \t]*$/u.test(line.text)) {
        end = line.to;
        break;
      }
    }
  }
  frontMatter.set(state, end);
  return end;
}

/** Local syntax metadata, including unresolved references that Lezer sees as text. */
export function footnoteMarkers(
  state: EditorState,
  from: number,
  to: number,
  tree = syntaxTree(state),
): readonly FootnoteMarker[] {
  if (!state.facet(editingMarkdownProfile).features.footnotes) return [];
  if (from < 0 || to > state.doc.length || from > to) return [];
  const first = state.doc.lineAt(from).from;
  const last = state.doc.lineAt(to).to;
  const key = `${first}:${last}`;
  const entries = cache.get(state) ?? new Map<string, MarkerEntry>();
  cache.set(state, entries);
  let entry = entries.get(key);
  if (!entry || entry.tree !== tree) {
    const markers: FootnoteMarker[] = [];
    const math = protectedMathRanges(state, first, last, tree);
    const prefixes = new Map(
      collectContainerLines(state, tree, first, last).map((line) => [
        line.from,
        line.prefixTo,
      ]),
    );
    for (const match of state.doc
      .sliceString(first, last)
      .matchAll(/\[\^([^\]\s]+)\]/gu)) {
      const at = first + match.index;
      let escapes = 0;
      for (
        let cursor = at - 1;
        cursor >= first && state.doc.sliceString(cursor, cursor + 1) === "\\";
        cursor--
      )
        escapes++;
      if (
        escapes % 2 ||
        at < frontMatterEnd(state) ||
        math.some((span) => at > span.from && at < span.to)
      )
        continue;
      if (isFootnoteLiteralContext(state, at, tree)) continue;
      let definitionAllowed = true;
      for (let node = tree.resolve(at, 1); node; node = node.parent!) {
        if (/^(?:ATXHeading[1-6]|SetextHeading[12])$/u.test(node.name))
          definitionAllowed = false;
      }
      const line = state.doc.lineAt(at);
      const prefix = state.doc.sliceString(
        prefixes.get(line.from) ?? line.from,
        at,
      );
      const definition =
        definitionAllowed &&
        /^ {0,3}$/u.test(prefix) &&
        state.doc.sliceString(
          at + match[0].length,
          at + match[0].length + 1,
        ) === ":";
      markers.push({
        from: at,
        to: at + match[0].length + (definition ? 1 : 0),
        identifier: match[1]!,
        kind: definition ? "definition-label" : "reference",
      });
    }
    entry = { tree, markers };
    entries.set(key, entry);
  }
  return entry.markers.filter(
    (marker) => marker.from <= to && marker.to >= from,
  );
}

export function footnoteMarkerAt(
  state: EditorState,
  at: number,
  tree = syntaxTree(state),
): FootnoteMarker | null {
  if (!Number.isInteger(at) || at < 0 || at > state.doc.length) return null;
  return (
    footnoteMarkers(state, at, at, tree).find(
      (marker) => at >= marker.from && at <= marker.to,
    ) ?? null
  );
}
