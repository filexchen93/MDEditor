import { syntaxTree } from "@codemirror/language";
import {
  readContainerSource,
  readFastContainerSource,
} from "./container-source.js";
import {
  Facet,
  RangeSet,
  RangeValue,
  StateField,
  type EditorState,
  type Transaction,
} from "@codemirror/state";
export const markdownPairingEnabled = Facet.define<boolean, boolean>({
  combine: (values) => values.some(Boolean),
});
import {
  collectMarkdownExtensionRanges,
  defaultMarkdownProfile,
  type MarkdownProfile,
} from "@mdeditor/markdown";

export const editingMarkdownProfile = Facet.define<
  MarkdownProfile,
  MarkdownProfile
>({
  combine: (values) => values.at(-1) ?? defaultMarkdownProfile,
});
interface Span {
  from: number;
  to: number;
}
type MathEntries = Map<string, readonly Span[]>;
const blockCandidates = new WeakMap<EditorState["doc"], boolean>();

class MathRange extends RangeValue {
  override startSide = 1;
  override endSide = -1;
}
const mathRange = new MathRange();

function keepsBlockBoundaries(transaction: Transaction): boolean {
  let safe = true;
  transaction.changes.iterChanges((from, to, nextFrom, nextTo, inserted) => {
    if (!safe) return;
    const before = transaction.startState.doc.lineAt(from);
    const after = transaction.newDoc.lineAt(nextFrom);
    if (
      to > before.to ||
      nextTo > after.to ||
      before.length > 65536 ||
      after.length > 65536 ||
      /[\r\n$`~<>\\]/u.test(
        transaction.startState.sliceDoc(
          Math.max(before.from, from - 1),
          Math.min(before.to, to + 1),
        ) + inserted.toString(),
      ) ||
      /[<>]/u.test(before.text + after.text)
    ) {
      safe = false;
      return;
    }
    const prefix = /^[ \t]*/u;
    const oldPrefix = prefix.exec(before.text)![0];
    const newPrefix = prefix.exec(after.text)![0];
    // Nonempty prose with unchanged indentation cannot open/close math, a
    // fence, HTML, a list, a quote, a definition, or a front-matter boundary.
    // Other edits use the complete collector rather than guessing ownership.
    safe =
      oldPrefix === newPrefix &&
      /^\p{L}/u.test(before.text.slice(oldPrefix.length)) &&
      /^\p{L}/u.test(after.text.slice(newPrefix.length));
  });
  return safe;
}

/** Map source-derived candidates; query-time AST ownership is never cached here. */
export const rootMathRangeIndex = StateField.define<
  Map<MarkdownProfile, RangeSet<MathRange>>
>({
  create: () => new Map(),
  update(index, transaction) {
    if (!transaction.docChanged)
      return transaction.reconfigured ? new Map() : index;
    if (!keepsBlockBoundaries(transaction)) return new Map();
    const candidate = blockCandidates.get(transaction.startState.doc);
    if (candidate !== undefined)
      blockCandidates.set(transaction.newDoc, candidate);
    if (transaction.reconfigured) return new Map();
    return new Map(
      [...index].map(([profile, ranges]) => [
        profile,
        ranges.map(transaction.changes),
      ]),
    );
  },
});
// Selection-only states share the immutable document and parser tree. Keep
// complete and partial trees distinct, and do not retain an editor's history.
const mathCache = new WeakMap<
  EditorState["doc"],
  WeakMap<ReturnType<typeof syntaxTree>, WeakMap<MarkdownProfile, MathEntries>>
>();

/** Math is edited through its own syntax, never by injecting text-style marks. */
export function protectedMathRanges(
  state: EditorState,
  from: number,
  to: number,
  tree: ReturnType<typeof syntaxTree> = syntaxTree(state),
  kind: "all" | "block" = "all",
): readonly Span[] {
  const profile = state.facet(editingMarkdownProfile);
  if (
    !profile.features.blockMath &&
    (kind === "block" || !profile.features.inlineMath)
  )
    return [];
  let trees = mathCache.get(state.doc);
  if (!trees) mathCache.set(state.doc, (trees = new WeakMap()));
  let profiles = trees.get(tree);
  if (!profiles) trees.set(tree, (profiles = new WeakMap()));
  let cache = profiles.get(profile);
  if (!cache)
    profiles.set(profile, (cache = new Map<string, readonly Span[]>()));
  const spans: Span[] = [];
  let hasBlocks = blockCandidates.get(state.doc);
  if (hasBlocks === undefined) {
    hasBlocks = state.doc.sliceString(0).includes("$$");
    blockCandidates.set(state.doc, hasBlocks);
  }
  type Node = ReturnType<ReturnType<typeof syntaxTree>["resolveInner"]>;
  const containerKey = (node: Node) => `${node.name}:${node.from}:${node.to}`;
  const belongsToScope = (range: Span, owner?: Node) => {
    const line = state.doc.lineAt(range.from);
    const offset = state.doc.sliceString(range.from, line.to).indexOf("$$");
    if (offset < 0) return false;
    let container: Node | null = null;
    for (
      let node: Node | null = tree.resolveInner(range.from + offset + 1, 1);
      node;
      node = node.parent
    ) {
      if (
        [
          "FencedCode",
          "CodeBlock",
          "InlineCode",
          "HTMLBlock",
          "HTMLTag",
        ].includes(node.name)
      )
        return false;
      if (!container && ["Blockquote", "ListItem"].includes(node.name))
        container = node;
    }
    return owner
      ? container !== null && containerKey(container) === containerKey(owner)
      : container === null;
  };
  // The host parser bounds eager block lookahead. Derive complete display-math
  // ranges from their enclosing source, rather than from individual paragraphs.
  const blockScope = (owner?: Node) => {
    if (!hasBlocks || !profile.features.blockMath) return;
    const indexes = owner ? undefined : state.field(rootMathRangeIndex, false);
    const indexed = indexes?.get(profile);
    if (indexed) {
      indexed.between(
        Math.max(0, from - 1),
        Math.min(state.doc.length, to + 1),
        (start, end) => {
          if (
            start <= to &&
            end >= from &&
            belongsToScope({ from: start, to: end })
          )
            spans.push({ from: start, to: end });
        },
      );
      return;
    }
    const key = `blocks:${owner ? containerKey(owner) : "document"}`;
    let ranges = cache.get(key);
    if (!ranges) {
      const start = owner?.from ?? 0,
        end = owner?.to ?? state.doc.length;
      const local = owner
        ? (readFastContainerSource(state, tree, start, end, owner) ??
          readContainerSource(state, tree, start, end, owner))
        : { source: state.doc.sliceString(0), position: (at: number) => at };
      ranges = (
        /^ {0,3}\$\$/mu.test(local.source)
          ? collectMarkdownExtensionRanges(local.source, profile)
          : []
      )
        .filter((range) => range.kind === "block-math")
        .map((range) => ({
          from: local.position(range.from),
          to: local.position(range.to),
        }));
      cache.set(key, ranges);
    }
    if (indexes)
      indexes.set(
        profile,
        RangeSet.of(
          ranges.map((range) => mathRange.range(range.from, range.to)),
          true,
        ),
      );
    spans.push(
      ...ranges.filter(
        (range) =>
          range.from <= to && range.to >= from && belongsToScope(range, owner),
      ),
    );
  };
  blockScope();
  const covered = () =>
    spans.some((range) => range.from <= from && range.to >= to);
  if (covered()) return spans;
  tree.iterate({
    from,
    to,
    enter(node) {
      if (["Blockquote", "ListItem"].includes(node.name)) {
        blockScope(node.node);
        if (covered()) return false;
      }
      if (kind === "block") return;
      if (
        ![
          "Paragraph",
          "Task",
          "ATXHeading1",
          "ATXHeading2",
          "ATXHeading3",
          "ATXHeading4",
          "ATXHeading5",
          "ATXHeading6",
          "SetextHeading1",
          "SetextHeading2",
          "TableCell",
        ].includes(node.name)
      )
        return;
      const key = `${node.from}:${node.to}`;
      let ranges = cache.get(key);
      if (!ranges) {
        const source = state.doc.sliceString(node.from, node.to);
        if (!source.includes("$")) ranges = [];
        else if (node.to === tree.length && tree.length < state.doc.length)
          // A temporary prefix tree cannot prove that a later delimiter closes.
          ranges = [{ from: node.from, to: node.to }];
        else {
          let nested = false;
          for (let parent = node.node.parent; parent; parent = parent.parent)
            if (["Blockquote", "ListItem"].includes(parent.name)) {
              nested = true;
              break;
            }
          const local = nested
            ? (readFastContainerSource(
                state,
                tree,
                node.from,
                node.to,
                node.node,
              ) ??
              readContainerSource(state, tree, node.from, node.to, node.node))
            : { source, position: (at: number) => node.from + at };
          ranges = collectMarkdownExtensionRanges(local.source, profile)
            .filter(
              (range) =>
                range.kind === "inline-math" || range.kind === "block-math",
            )
            .map((range) => ({
              from: local.position(range.from),
              to: local.position(range.to),
            }));
        }
        cache.set(key, ranges);
      }
      spans.push(...ranges);
      return false;
    },
  });
  const unique = new Map(
    spans.map((span) => [`${span.from}:${span.to}`, span]),
  );
  return [...unique.values()].sort((a, b) => a.from - b.from);
}
