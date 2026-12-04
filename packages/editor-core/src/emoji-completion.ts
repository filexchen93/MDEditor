import {
  CompletionContext,
  pickedCompletion,
  selectedCompletion,
  type CompletionResult,
} from "@codemirror/autocomplete";
import { isolateHistory } from "@codemirror/commands";
import { EditorSelection, EditorState, Prec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { collectMarkdownExtensionRanges } from "@mdeditor/markdown";
import { editingMarkdownProfile } from "./editing-context.js";
import { syntaxTreeAt } from "./syntax-context.js";
import { typingStyleState } from "./typing-style.js";
import { emojiAliasMatches } from "./writing-symbols.js";

const excludedNodes = new Set([
  "Autolink",
  "CodeBlock",
  "Comment",
  "FencedCode",
  "FrontMatter",
  "HTMLBlock",
  "HTMLTag",
  "Image",
  "InlineCode",
  "LinkLabel",
  "LinkReference",
  "LinkTitle",
  "MathText",
  "ProcessingInstruction",
  "URL",
]);

export function emojiCompletion(
  context: CompletionContext,
): CompletionResult | null {
  const { state, pos } = context;
  const typing = state.field(typingStyleState, false);
  if (
    state.readOnly ||
    state.selection.ranges.length !== 1 ||
    !state.selection.main.empty ||
    typing?.composing ||
    typing?.ending
  )
    return null;
  const match = context.matchBefore(/:(?:[a-z][a-z0-9_+-]{0,31}|\+1)/iu);
  if (!match) return null;
  const line = state.doc.lineAt(pos);
  const before = state.sliceDoc(
    Math.max(line.from, match.from - 1),
    match.from,
  );
  const after = state.sliceDoc(pos, Math.min(line.to, pos + 1));
  if (/[a-z0-9_./\\:@+-]/iu.test(before) || /[a-z0-9_:+-]/iu.test(after))
    return null;
  const matches = emojiAliasMatches(match.text.slice(1).toLowerCase());
  if (!matches.length) return null;
  const tree = syntaxTreeAt(state, line.to);
  if (tree.length < line.to || line.length > 32768) return null;
  for (let node = tree.resolve(match.from, 1); node;) {
    if (excludedNodes.has(node.name)) return null;
    if (!node.parent) break;
    node = node.parent;
  }
  if (
    line.text.includes("$") &&
    collectMarkdownExtensionRanges(
      line.text,
      state.facet(editingMarkdownProfile),
    ).some(
      (range) =>
        (range.kind === "inline-math" || range.kind === "block-math") &&
        range.from < pos - line.from &&
        range.to > match.from - line.from,
    )
  )
    return null;
  return {
    from: match.from,
    to: pos,
    filter: false,
    options: matches.map(({ text, name, alias }) => ({
      label: alias,
      displayLabel: `${text}  ${name}`,
      detail: `:${alias}:`,
      type: "emoji",
      apply(view, completion, from, to) {
        const { state } = view;
        const typing = state.field(typingStyleState, false);
        if (
          state.readOnly ||
          view.composing ||
          typing?.composing ||
          typing?.ending ||
          state.selection.ranges.length !== 1 ||
          !state.selection.main.empty ||
          state.selection.main.head !== to
        )
          return;
        view.dispatch({
          changes: { from, to, insert: text },
          selection: EditorSelection.cursor(from + text.length),
          annotations: [
            isolateHistory.of("full"),
            pickedCompletion.of(completion),
          ],
          userEvent: "input.complete.emoji",
          scrollIntoView: true,
        });
      },
    })),
  };
}

const completionData = [{ autocomplete: emojiCompletion }];
export const emojiCompletionExtension = [
  EditorState.languageData.of(() => completionData),
  Prec.highest(
    EditorView.domEventHandlers({
      keydown(event, view) {
        if (
          event.key !== "Enter" ||
          event.altKey ||
          event.ctrlKey ||
          event.metaKey ||
          event.shiftKey ||
          event.isComposing ||
          event.keyCode === 229 ||
          view.composing
        )
          return false;
        const { state } = view;
        const selected = selectedCompletion(state);
        if (selected?.type !== "emoji") return false;
        // A visible emoji can be confirmed as soon as it appears. Validate the
        // alias at the live caret before accepting the selected row.
        const pos = state.selection.main.head;
        const result = emojiCompletion(
          new CompletionContext(state, pos, false),
        );
        const option = result?.options.find(
          ({ label }) => label === selected.label,
        );
        if (!result || typeof option?.apply !== "function") return false;
        option.apply(view, option, result.from, pos);
        return true;
      },
    }),
  ),
];
