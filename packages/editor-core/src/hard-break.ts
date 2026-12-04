import { ensureSyntaxTree } from "@codemirror/language";
import { isolateHistory } from "@codemirror/commands";
import {
  EditorSelection,
  Text,
  type EditorState,
  type TransactionSpec,
} from "@codemirror/state";
import { prosePasteContext } from "./container-paste.js";
import {
  protectedMathRanges,
  editingMarkdownProfile,
} from "./editing-context.js";
import {
  collectMarkdownExtensionRanges,
  type MarkdownProfile,
} from "@mdeditor/markdown";
import { formatSelectedTextStyle } from "./inline-formatting.js";
import { createSelectionInputTransaction } from "./selection-input.js";
import { getTableEditAvailability } from "./table.js";
import { isTableBlockCaret } from "./structural-selection.js";
import { recordLiteralSelection } from "./selection-history.js";
import { lineContentStart } from "./container-prefix.js";
import {
  caretStyleFlags,
  setTypingStyles,
  typingStyleBits,
} from "./typing-style.js";

type Tree = NonNullable<ReturnType<typeof ensureSyntaxTree>>;
const metadataCache = new WeakMap<
  Text,
  { profile: MarkdownProfile; range: { from: number; to: number } | undefined }
>();
interface Context {
  inline: boolean;
  continuation: string;
  body: number;
  end: number;
}

function contextAt(
  state: EditorState,
  tree: Tree,
  at: number,
  bias: -1 | 1,
): Context | null {
  for (let node = tree.resolve(at, bias); node; node = node.parent!) {
    if (
      [
        "InlineCode",
        "FencedCode",
        "CodeBlock",
        "HTMLBlock",
        "LinkReference",
        "Autolink",
        "Image",
      ].includes(node.name)
    )
      return null;
    if (
      (/(?:Mark|URL|LinkTitle|LinkLabel)$/u.test(node.name) ||
        ["HTMLTag", "Escape", "Entity"].includes(node.name)) &&
      at > node.from &&
      at < node.to
    )
      return null;
  }
  if (
    protectedMathRanges(state, at, at, tree).some(
      (range) => at > range.from && at < range.to,
    )
  )
    return null;
  if (isTableBlockCaret(state, at)) {
    const lane = state.update({
      selection: EditorSelection.cursor(at),
      filter: false,
    }).state;
    return getTableEditAvailability(lane).addRowAfter
      ? { inline: true, continuation: "", body: at, end: at }
      : null;
  }
  const context = prosePasteContext(state, at, bias);
  if (
    !context ||
    !/^(?:Paragraph|Task|ATXHeading[1-6]|SetextHeading[12])$/u.test(
      context.node.name,
    ) ||
    at < context.body
  )
    return null;
  const heading = /Heading/u.test(context.node.name);
  if (
    /^Setext/u.test(context.node.name) &&
    state.doc.lineAt(at).number === state.doc.lineAt(context.node.to).number
  )
    return null;
  let continuation = context.continuation;
  // Footnote body continuations need indentation in addition to outer containers.
  const first = state.doc.lineAt(context.node.from);
  if (
    /^\[\^[^\]\r\n]+\]:[ \t]*/u.test(
      state.doc.sliceString(context.node.from, first.to),
    )
  )
    continuation += "    ";
  return {
    inline: heading,
    continuation,
    body: context.body,
    end: context.node.to,
  };
}

export function canInsertHardBreak(state: EditorState): boolean {
  if (state.readOnly) return false;
  const profile = state.facet(editingMarkdownProfile);
  let metadata = metadataCache.get(state.doc);
  if (!metadata || metadata.profile !== profile) {
    metadata = {
      profile,
      range:
        state.doc.line(1).text === "---"
          ? collectMarkdownExtensionRanges(state.doc.toString(), profile).find(
              (range) => range.kind === "front-matter",
            )
          : undefined,
    };
    metadataCache.set(state.doc, metadata);
  }
  if (
    metadata.range &&
    state.selection.ranges.some(
      (range) =>
        range.from < metadata.range!.to && range.to >= metadata.range!.from,
    )
  )
    return false;
  const tree = ensureSyntaxTree(state, state.selection.ranges.at(-1)!.to, 50);
  return (
    !!tree &&
    state.selection.ranges.every((range) =>
      range.empty
        ? (contextAt(state, tree, range.head, 1) ??
          contextAt(state, tree, range.head, -1))
        : contextAt(state, tree, range.from, 1) &&
          contextAt(state, tree, range.to, -1),
    )
  );
}

function hasVisibleText(
  state: EditorState,
  tree: Tree,
  from: number,
  to: number,
): boolean {
  const omitted: { from: number; to: number }[] = [];
  tree.iterate({
    from,
    to,
    enter(node) {
      if (
        /(?:Mark|URL|LinkTitle|LinkLabel)$/u.test(node.name) ||
        ["HTMLTag", "HTMLBlock"].includes(node.name)
      ) {
        omitted.push({
          from: Math.max(from, node.from),
          to: Math.min(to, node.to),
        });
        return false;
      }
    },
  });
  let cursor = from;
  for (const span of omitted.sort((a, b) => a.from - b.from)) {
    if (/\S/u.test(state.doc.sliceString(cursor, Math.max(cursor, span.from))))
      return true;
    cursor = Math.max(cursor, span.to);
  }
  return /\S/u.test(state.doc.sliceString(cursor, to));
}

/** One local source transaction; derive styles and container identity from Markdown. */
export function createHardBreakTransaction(
  state: EditorState,
): TransactionSpec | null {
  if (!canInsertHardBreak(state)) return null;
  const originalTree = ensureSyntaxTree(
    state,
    state.selection.ranges.at(-1)!.to,
    50,
  )!;
  const originals = state.selection.ranges.map(
    (range) =>
      contextAt(state, originalTree, range.from, 1) ??
      contextAt(state, originalTree, range.from, -1)!,
  );
  const deletion = state.selection.ranges.some((range) => !range.empty)
    ? createSelectionInputTransaction(
        state,
        state.selection.ranges.map(() => Text.empty),
        "type",
        true,
      )
    : null;
  if (state.selection.ranges.some((range) => !range.empty) && !deletion)
    return null;
  const removed = state.update({ ...deletion, filter: false });
  const clean = removed.state;
  const tree = ensureSyntaxTree(clean, clean.selection.ranges.at(-1)!.to, 50);
  if (!tree || clean.selection.ranges.length !== originals.length) return null;
  const values: string[] = [];
  const replacements = [...clean.selection.ranges];
  for (const [id, range] of clean.selection.ranges.entries()) {
    const context =
      contextAt(clean, tree, range.head, -1) ??
      contextAt(clean, tree, range.head, 1);
    if (!context) {
      const line = clean.doc.lineAt(range.head);
      if (lineContentStart(clean, line, tree) !== line.to) return null;
      const original = originals[id]!;
      values.push(
        original.inline
          ? "<br>"
          : "<br>\n" + original.continuation + "\n" + original.continuation,
      );
    } else if (context.inline) values.push("<br>");
    else {
      const line = clean.doc.lineAt(range.head);
      if (
        line.to < context.end &&
        !hasVisibleText(clean, tree, range.head, line.to)
      ) {
        // Upgrade the existing soft boundary; do not create an empty paragraph.
        const next = clean.doc.line(line.number + 1);
        const body = lineContentStart(clean, next, tree);
        replacements[id] = EditorSelection.range(line.to, body);
        values.push("  \n" + clean.doc.sliceString(next.from, body));
        continue;
      }
      // Standard trailing spaces consume the newline under either soft policy,
      // and leave no literal backslash when the paragraph has no following text.
      const left = hasVisibleText(clean, tree, context.body, range.head);
      const right = hasVisibleText(clean, tree, range.head, context.end);
      values.push(
        (left ? "  \n" : right ? "\\\n" : "<br>\n\n") + context.continuation,
      );
    }
  }
  const placeholder = clean.changes(
    replacements.map((range, id) => ({
      from: range.from,
      to: range.to,
      insert: "x".repeat(values[id]!.length),
    })),
  );
  const scaffold = clean.update({
    changes: placeholder,
    selection: EditorSelection.create(
      replacements.map((range, id) => {
        const from = placeholder.mapPos(range.from, -1);
        return EditorSelection.range(from, from + values[id]!.length);
      }),
      clean.selection.mainIndex,
    ),
    filter: false,
  });
  const rendered = formatSelectedTextStyle(
    scaffold.state,
    "inlineCode",
    undefined,
    undefined,
    new Map(values.map((text, id) => [id, { text, flags: 0, raw: true }])),
  );
  if (!rendered?.changes) return null;
  const result = scaffold.state.update({ ...rendered, filter: false });
  return {
    changes: removed.changes.compose(scaffold.changes).compose(result.changes),
    selection: EditorSelection.create(
      result.newSelection.ranges.map((range) =>
        EditorSelection.cursor(range.to),
      ),
      state.selection.mainIndex,
    ),
    annotations: isolateHistory.of("full"),
    effects: [
      recordLiteralSelection.of(),
      setTypingStyles.of(
        state.selection.ranges.map((range, id) => ({
          at: result.newSelection.ranges[id]!.head,
          flags:
            caretStyleFlags(state, range.from) & ~typingStyleBits.inlineCode,
          skip: false,
        })),
      ),
    ],
    scrollIntoView: true,
    userEvent: "input.format.hardBreak",
  };
}
