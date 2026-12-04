import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { invertedEffects } from "@codemirror/commands";
import {
  Annotation,
  EditorSelection,
  EditorState,
  StateEffect,
  StateField,
  type Extension,
} from "@codemirror/state";
import { EditorView, ViewPlugin } from "@codemirror/view";
import {
  formatSelectedTextStyle,
  textStyleBits as typingStyleBits,
  textStyleNodeBits,
} from "./inline-formatting.js";
import { footnoteMarkerAt } from "./footnote-markers.js";
import { protectedMathRanges } from "./editing-context.js";

export { typingStyleBits };
export interface TypingStyleIntent {
  readonly at: number;
  readonly flags: number;
  readonly skip?: boolean;
  readonly allowCode?: boolean;
}
interface TypingStyles {
  readonly intents: readonly TypingStyleIntent[];
  readonly composing: boolean;
  readonly ending: boolean;
  readonly composition: {
    readonly from: number;
    readonly to: number;
    readonly tableInput?: boolean;
  } | null;
}
const empty: TypingStyles = {
  intents: [],
  composing: false,
  ending: false,
  composition: null,
};
export const setTypingStyles =
  StateEffect.define<readonly TypingStyleIntent[]>();
export type SelectionTypingStyles = readonly Omit<TypingStyleIntent, "at">[];
export const restoreSelectionTypingStyles = StateEffect.define<{
  readonly styles: SelectionTypingStyles;
  readonly previous: SelectionTypingStyles;
  readonly allowSelections?: boolean;
}>();
export const typingStyleComposition = StateEffect.define<boolean>();
export const typingTableInput = Annotation.define<boolean>();
const finishComposition = StateEffect.define<void>();

export const typingStyleState = StateField.define<TypingStyles>({
  create: () => empty,
  update(value, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(restoreSelectionTypingStyles)) {
        const ranges = transaction.newSelection.ranges;
        const styles = effect.value.styles;
        return {
          ...value,
          intents:
            styles.length === ranges.length &&
            (effect.value.allowSelections ||
              ranges.every((range) => range.empty))
              ? styles.map((style, index) => ({
                  ...style,
                  at: ranges[index]!.head,
                }))
              : [],
          composition: null,
          ending: false,
        };
      }
      if (effect.is(setTypingStyles))
        return {
          ...value,
          intents: effect.value,
          composition: null,
          ending: false,
        };
      if (effect.is(typingStyleComposition))
        return { ...value, composing: effect.value, ending: !effect.value };
      if (effect.is(finishComposition))
        return { ...value, composing: false, ending: false, composition: null };
    }
    if (!value.intents.length) return value;
    if (transaction.isUserEvent("undo") || transaction.isUserEvent("redo"))
      return empty;
    if (transaction.docChanged) {
      let newline = false;
      transaction.changes.iterChanges(
        (_from, _to, _newFrom, _newTo, insert) => {
          newline ||= insert.lines > 1;
        },
      );
      if (newline) return empty;
      if (
        !transaction.isUserEvent("input.type") &&
        !transaction.isUserEvent("delete")
      )
        return empty;
      let composition = value.composition
        ? {
            ...value.composition,
            from: transaction.changes.mapPos(value.composition.from, -1),
            to: transaction.changes.mapPos(value.composition.to, 1),
          }
        : null;
      if (
        value.composing ||
        value.ending ||
        transaction.isUserEvent("input.type.compose")
      ) {
        transaction.changes.iterChanges((_from, _to, from, to) => {
          if (from < to)
            composition = composition
              ? {
                  from: Math.min(composition.from, from),
                  to: Math.max(composition.to, to),
                  tableInput:
                    composition.tableInput ||
                    transaction.annotation(typingTableInput),
                }
              : {
                  from,
                  to,
                  tableInput: transaction.annotation(typingTableInput),
                };
        });
      }
      const intents = value.intents.map((intent) => ({
        ...intent,
        at: transaction.changes.mapPos(intent.at, 1),
      }));
      const ranges = transaction.newSelection.ranges;
      if (
        !composition &&
        (ranges.length !== intents.length ||
          ranges.some(
            (range, index) => !range.empty || range.head !== intents[index]!.at,
          ))
      )
        return empty;
      return { ...value, intents, composition };
    }
    if (transaction.selection) {
      const ranges = transaction.newSelection.ranges;
      if (
        (transaction.isUserEvent("select") &&
          !transaction.isUserEvent("select.literal-result")) ||
        ranges.length !== value.intents.length ||
        ranges.some(
          (range, index) =>
            !range.empty || range.head !== value.intents[index]!.at,
        )
      )
        return empty;
    }
    return value;
  },
});

export function caretStyleFlags(
  state: EditorState,
  at: number,
  tree: ReturnType<typeof syntaxTree> = syntaxTree(state),
): number {
  const pending = state
    .field(typingStyleState, false)
    ?.intents.find((intent) => intent.at === at);
  if (pending && !pending.skip) return pending.flags;
  let node = tree.resolve(at, -1);
  let flags = 0;
  for (;;) {
    const bit =
      node.name === "InlineCode"
        ? typingStyleBits.inlineCode
        : textStyleNodeBits[node.name as keyof typeof textStyleNodeBits];
    if (
      bit &&
      node.firstChild &&
      node.lastChild &&
      at >= node.firstChild.to &&
      at <= node.lastChild.from
    )
      flags |= bit;
    if (!node.parent) return flags;
    node = node.parent;
  }
}

export function canSetTypingStyle(
  state: EditorState,
  at: number,
  allowCode = false,
): boolean {
  const tree = ensureSyntaxTree(state, at, 50);
  if (!tree) return false;
  const marker = footnoteMarkerAt(state, at, tree);
  if (marker && at > marker.from && at < marker.to) return false;
  if (
    protectedMathRanges(state, at, at, tree).some(
      (range) => at > range.from && at < range.to,
    )
  )
    return false;
  let node = tree.resolve(at, 1);
  for (;;) {
    if (
      [
        "FencedCode",
        "CodeBlock",
        "HTMLBlock",
        "Image",
        "URL",
        "LinkTitle",
        "LinkReference",
        "Autolink",
      ].includes(node.name) ||
      (node.name === "InlineCode" && !allowCode)
    )
      return false;
    if (/(?:Mark|Marker)$/u.test(node.name) && at > node.from && at < node.to)
      return false;
    if (!node.parent) return true;
    node = node.parent;
  }
}

export function styleInsertedRanges(
  state: EditorState,
  ranges: readonly {
    from: number;
    to: number;
    flags: number;
    skip?: boolean;
    allowCode?: boolean;
    tableInput?: boolean;
    tableBreaks?: readonly number[];
  }[],
  tableInput = false,
) {
  const replacements = new Map<
    number,
    {
      text: string;
      flags: number;
      tableInput: boolean;
      tableBreaks?: readonly number[];
    }
  >();
  const placeholders = ranges.flatMap((range, index) => {
    if (range.skip) return [];
    replacements.set(index, {
      text: state.doc.sliceString(range.from, range.to),
      flags: range.flags,
      tableInput: range.tableInput ?? tableInput,
      tableBreaks: range.tableBreaks,
    });
    return [
      {
        from: range.from,
        to: range.to,
        insert: "x".repeat(range.to - range.from),
      },
    ];
  });
  // Parse with neutral characters before rendering the actual input. Whitespace
  // or punctuation must not invalidate enclosing marks before we can split them.
  const scaffold = state.update(
    {
      changes: placeholders,
      selection: EditorSelection.create(
        ranges.map((range) => EditorSelection.range(range.from, range.to)),
      ),
    },
    { filter: false },
  );
  const spec = formatSelectedTextStyle(
    scaffold.state,
    "inlineCode",
    undefined,
    new Set(replacements.keys()),
    replacements,
  );
  const rendered = spec?.changes
    ? scaffold.state.update({ ...spec, filter: false })
    : null;
  const current =
    rendered?.state ??
    state.update({
      selection: EditorSelection.create(
        ranges.map((range) => EditorSelection.range(range.from, range.to)),
      ),
      filter: false,
    }).state;
  const changes = rendered
    ? scaffold.changes.compose(rendered.changes)
    : state.changes([]);
  const selection = EditorSelection.create(
    current.selection.ranges.map((range) => EditorSelection.cursor(range.to)),
    state.selection.mainIndex,
  );
  return {
    changes,
    selection,
    formatted: rendered !== null,
    intents: selection.ranges.map((range, index) => ({
      at: range.head,
      flags: ranges[index]!.flags,
      skip: ranges[index]!.skip,
      allowCode: ranges[index]!.allowCode,
    })),
  };
}

const inputStyles = EditorState.transactionFilter.of((transaction) => {
  const value = transaction.startState.field(typingStyleState);
  if (
    !value.intents.length ||
    !transaction.docChanged ||
    !transaction.isUserEvent("input.type") ||
    value.composing ||
    value.ending ||
    value.composition ||
    transaction.isUserEvent("input.type.compose")
  )
    return transaction;
  const ranges: {
    from: number;
    to: number;
    flags: number;
    skip?: boolean;
    allowCode?: boolean;
  }[] = [];
  transaction.changes.iterChanges((from, to, newFrom, newTo, insert) => {
    const intent = value.intents.find(
      (intent) => intent.at >= from && intent.at <= to,
    );
    if (intent && newFrom < newTo && insert.lines === 1)
      ranges.push({
        from: newFrom,
        to: newTo,
        flags: intent.flags,
        skip: intent.skip,
        allowCode: intent.allowCode,
      });
  });
  if (ranges.length !== value.intents.length) return transaction;
  const result = styleInsertedRanges(
    transaction.state,
    ranges,
    transaction.annotation(typingTableInput),
  );
  return [
    transaction,
    {
      changes: result.changes,
      selection: result.selection,
      effects: setTypingStyles.of(result.intents),
      sequential: true,
    },
  ];
});

export function commitTypingComposition(state: EditorState) {
  const value = state.field(typingStyleState);
  if (value.composing || !value.ending) return null;
  // Native composition is a single input session. Never turn several changed
  // carets into one bounding selection that would also format the text between.
  if (value.intents.length > 1 || state.selection.ranges.length > 1)
    return { effects: [setTypingStyles.of([]), finishComposition.of()] };
  if (
    !value.composition ||
    !value.intents.length ||
    value.composition.from >= value.composition.to
  )
    return { effects: finishComposition.of() };
  const result = styleInsertedRanges(
    state,
    [
      {
        ...value.composition,
        flags: value.intents[0]!.flags,
        skip: value.intents[0]!.skip,
        allowCode: value.intents[0]!.allowCode,
      },
    ],
    value.composition.tableInput,
  );
  return {
    changes: result.changes,
    selection: result.selection,
    effects: [setTypingStyles.of(result.intents), finishComposition.of()],
    userEvent: "input.type.compose",
  };
}

export function createTypingStyleExtension(): Extension {
  return [
    typingStyleState,
    invertedEffects.of((transaction) =>
      transaction.effects.flatMap((effect) =>
        effect.is(restoreSelectionTypingStyles)
          ? [
              restoreSelectionTypingStyles.of({
                styles: effect.value.previous,
                previous: effect.value.styles,
                allowSelections: effect.value.allowSelections,
              }),
            ]
          : [],
      ),
    ),
    inputStyles,
    ViewPlugin.define((view) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      let endTimer: ReturnType<typeof setTimeout> | undefined;
      let disposed = false;
      const flush = () => {
        timer = undefined;
        const value = view.state.field(typingStyleState);
        if (disposed || value.composing || !value.ending) return;
        if (view.composing) {
          timer = setTimeout(flush, 30);
          return;
        }
        const transaction = commitTypingComposition(view.state);
        if (transaction) view.dispatch(transaction);
      };
      const onStart = () => {
        if (endTimer !== undefined) clearTimeout(endTimer);
        flush();
        if (timer !== undefined) clearTimeout(timer);
        view.dispatch({ effects: typingStyleComposition.of(true) });
      };
      const onEnd = () => {
        endTimer = setTimeout(() => {
          if (!disposed)
            view.dispatch({ effects: typingStyleComposition.of(false) });
        }, 0);
      };
      view.dom.addEventListener("compositionstart", onStart, true);
      view.dom.addEventListener("compositionend", onEnd, true);
      return {
        update(update) {
          const value = update.state.field(typingStyleState);
          if (value.ending) {
            if (timer !== undefined) clearTimeout(timer);
            timer = setTimeout(flush, 30);
          }
        },
        destroy() {
          disposed = true;
          if (endTimer !== undefined) clearTimeout(endTimer);
          if (timer !== undefined) clearTimeout(timer);
          view.dom.removeEventListener("compositionstart", onStart, true);
          view.dom.removeEventListener("compositionend", onEnd, true);
        },
      };
    }),
    EditorView.inputHandler.of((view) => {
      const pending = view.state.field(typingStyleState);
      if (
        pending.intents.some(
          (intent) =>
            !intent.skip &&
            !canSetTypingStyle(
              view.state,
              intent.at,
              intent.allowCode || Boolean(intent.flags & 8),
            ),
        )
      )
        view.dispatch({ effects: setTypingStyles.of([]) });
      return false;
    }),
  ];
}
