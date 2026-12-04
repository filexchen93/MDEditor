import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import {
  EditorSelection,
  StateEffect,
  type TransactionSpec,
} from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { lineContentStart } from "./container-prefix.js";
import { isLiteralBlockCaret } from "./structural-selection.js";
import { markdownLinkAtPosition } from "./link-editing.js";
import {
  caretStyleFlags,
  restoreSelectionTypingStyles,
  setTypingStyles,
  typingStyleState,
  type TypingStyleIntent,
} from "./typing-style.js";

/** Both deletion paths must retain the applied caret and its typing context. */
export function dispatchSelectionDeletion(
  view: EditorView,
  spec: TransactionSpec,
  inheritStyles = false,
) {
  const original = view.state;
  let deleted = original.update({ ...spec, filter: false }).state;
  if (
    inheritStyles &&
    deleted.selection.ranges.length === original.selection.ranges.length
  ) {
    const ranges = deleted.selection.ranges.map((range, index) => {
      const before = original.selection.ranges[index]!;
      const target = markdownLinkAtPosition(original, before.from);
      const retained = markdownLinkAtPosition(deleted, range.head);
      return target &&
        retained &&
        before.from > target.from &&
        before.from <= target.from + 1 + target.rawLabel.length &&
        range.head === retained.from &&
        target.source === retained.source &&
        target.title === retained.title &&
        target.referenceLabel === retained.referenceLabel
        ? EditorSelection.cursor(range.head + 1)
        : range;
    });
    const selection = EditorSelection.create(
      ranges,
      deleted.selection.mainIndex,
    );
    if (!selection.eq(deleted.selection)) {
      spec = { ...spec, selection };
      deleted = deleted.update({ selection, filter: false }).state;
    }
  }
  const tree =
    ensureSyntaxTree(
      deleted,
      Math.max(...deleted.selection.ranges.map((range) => range.head)),
      50,
    ) ?? syntaxTree(deleted);
  const requested =
    spec.effects instanceof StateEffect
      ? [spec.effects]
      : [...(spec.effects ?? [])];
  if (
    inheritStyles &&
    deleted.selection.ranges.length === original.selection.ranges.length &&
    !requested.some((effect) => effect.is(setTypingStyles))
  ) {
    const before =
      ensureSyntaxTree(
        original,
        Math.max(...original.selection.ranges.map((range) => range.to)),
        50,
      ) ?? syntaxTree(original);
    requested.push(
      setTypingStyles.of(
        original.selection.ranges.map((range, index) => ({
          at: deleted.selection.ranges[index]!.head,
          flags: caretStyleFlags(original, range.from, before),
          allowCode: true,
          skip: isLiteralBlockCaret(original, range.from),
        })),
      ),
    );
  }
  const snapshot = (intents: readonly Omit<TypingStyleIntent, "at">[]) =>
    intents.map(({ flags, skip, allowCode }) => ({ flags, skip, allowCode }));
  const effects = requested.map((effect) =>
    effect.is(setTypingStyles)
      ? restoreSelectionTypingStyles.of({
          styles: snapshot(effect.value).map((style, index) => {
            const line = deleted.doc.lineAt(
              deleted.selection.ranges[index]!.head,
            );
            return lineContentStart(deleted, line, tree) === line.to
              ? { ...style, flags: 0, skip: true }
              : style;
          }),
          previous: snapshot(
            original.field(typingStyleState, false)?.intents ?? [],
          ),
        })
      : effect,
  );
  const transaction = original.update({
    ...spec,
    effects,
    userEvent: "delete.selection",
  });
  view.dispatch(transaction);
  // History's default source-range mapping cannot recover scaffolded carets.
  // Record the actual applied selection, including its main range, explicitly.
  view.dispatch({
    selection: transaction.state.selection,
    userEvent: "delete.selection",
  });
}
