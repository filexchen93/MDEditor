import { isolateHistory } from "@codemirror/commands";
import { markdownLanguage } from "@codemirror/lang-markdown";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { EditorView, keymap } from "@codemirror/view";
import {
  EditorSelection,
  EditorState,
  Facet,
  Prec,
  Text,
  Transaction,
  type TransactionSpec,
} from "@codemirror/state";
import {
  createParagraphBreakTransaction,
  createSelectionEditWithPositions,
  nextMarkdownContainerPrefix,
} from "./block-editing.js";
import { inlineStyleBoundary } from "./inline-formatting.js";
import { recordLiteralSelection } from "./selection-history.js";
import { dispatchSelectionDeletion } from "./selection-deletion-history.js";
import { markdownLinkAtPosition } from "./link-editing.js";
import {
  caretStyleFlags,
  setTypingStyles,
  styleInsertedRanges,
  typingStyleState,
} from "./typing-style.js";
import { markdownPairingEnabled } from "./editing-context.js";
import {
  isLiteralBlockCaret,
  isTableBlockCaret,
  stabilizeInsertedCodeFences,
} from "./structural-selection.js";
import { normalizeTableCellInput, parseTableRow } from "./table.js";
import { containerBlockPaste, prosePasteContext } from "./container-paste.js";
import {
  literalBlockAt,
  literalInputText,
  promoteSingleLineMath,
} from "./literal-block.js";

export const selectionInputEnabled = Facet.define<boolean, boolean>({
  combine: (values) => values.some(Boolean),
});

const replaceTypedSelection = (view: EditorView, text: string) => {
  if (
    view.composing ||
    (view.state.facet(markdownPairingEnabled) && /^[*_~`]$/u.test(text))
  )
    return false;
  const spec = createSelectionInputTransaction(
    view.state,
    view.state.selection.ranges.map(() =>
      Text.of(text.replace(/\r\n?/gu, "\n").split("\n")),
    ),
    "type",
  );
  if (!spec) return false;
  view.dispatch(spec);
  return true;
};

// Use the model selection before the browser edits a DOM containing hidden
// source marks and block widgets. DOM-diff coordinates can span other source.
export const selectionTyping = Prec.highest([
  EditorView.domEventHandlers({
    beforeinput(event, view) {
      if (
        !event.cancelable ||
        event.isComposing ||
        !event.data ||
        !["insertText", "insertReplacementText"].includes(event.inputType)
      )
        return false;
      if (!replaceTypedSelection(view, event.data)) return false;
      event.preventDefault();
      return true;
    },
  }),
  EditorView.inputHandler.of((view, _from, _to, text) =>
    replaceTypedSelection(view, text),
  ),
]);

export const selectionDeletion = Prec.highest([
  keymap.of(
    ["Backspace", "Delete"].map((key) => ({
      key,
      run(view: EditorView) {
        if (
          view.composing ||
          view.state.selection.ranges.some((range) => range.empty)
        )
          return false;
        const spec = createSelectionInputTransaction(
          view.state,
          view.state.selection.ranges.map(() => Text.empty),
          "type",
          true,
        );
        if (!spec) return false;
        dispatchSelectionDeletion(view, spec);
        return true;
      },
    })),
  ),
]);

interface InputContext {
  readonly flags: number;
  readonly target: ReturnType<typeof markdownLinkAtPosition>;
  readonly restoreLink: boolean;
}

function inputLinkAt(state: EditorState, at: number) {
  const direct = markdownLinkAtPosition(state, at);
  if (direct) return direct;
  for (const bias of [-1, 1] as const) {
    let node = syntaxTree(state).resolve(at, bias);
    for (;;) {
      if (node.name === "Link") return markdownLinkAtPosition(state, node.from);
      if (
        ["Image", "FencedCode", "CodeBlock"].includes(node.name) ||
        !node.parent
      )
        break;
      node = node.parent;
    }
  }
  return null;
}

function inputContexts(state: EditorState): InputContext[] {
  // Parsing can advance its context without updating the state's cached tree.
  // Read inherited styles from the completed tree used for this input.
  const tree =
    ensureSyntaxTree(
      state,
      Math.max(...state.selection.ranges.map((range) => range.to)),
      50,
    ) ?? syntaxTree(state);
  return state.selection.ranges.map((range) => {
    if (isLiteralBlockCaret(state, range.from))
      return { flags: 0, target: null, restoreLink: false };
    const target = inputLinkAt(state, range.from);
    return {
      flags: caretStyleFlags(state, range.from, tree),
      target,
      restoreLink: Boolean(
        target &&
        range.from > target.from &&
        range.from <= target.from + 1 + target.rawLabel.length,
      ),
    };
  });
}

function headingAt(state: EditorState, at: number) {
  let node = syntaxTree(state).resolve(at, 1);
  for (;;) {
    if (/^(?:ATXHeading|SetextHeading)[1-6]$/u.test(node.name)) return node;
    if (!node.parent) return null;
    node = node.parent;
  }
}

function insertLiteralAtCarets(
  state: EditorState,
  inserts: readonly Text[],
  contexts: readonly InputContext[],
  retainEmptyContext = false,
): TransactionSpec | null {
  const references = new Map<
    number,
    { from: number; to: number; insert: Text }
  >();
  const plans = state.selection.ranges.map((range, id) => {
    const { target, restoreLink, flags } = contexts[id]!;
    let at = range.head;
    let current = inputLinkAt(state, at);
    const table = isTableBlockCaret(state, at);
    const value = table
      ? normalizeTableCellInput(inserts[id]!.toString())
      : literalInputText(state, at, inserts[id]!.toString());
    if (
      (value.length || retainEmptyContext) &&
      restoreLink &&
      target &&
      current &&
      at === current.from &&
      current.source === target.source &&
      current.title === target.title &&
      current.referenceLabel === target.referenceLabel
    )
      at += 1;
    if ((value.length || retainEmptyContext) && flags & 8) {
      let node = syntaxTree(state).resolve(at, 1);
      while (node.parent && node.name === "CodeMark") node = node.parent;
      if (node.name === "InlineCode" && at === node.from)
        at = node.firstChild?.to ?? at;
    }
    current = inputLinkAt(state, at);
    if (
      value.length &&
      target?.referenceLabel !== null &&
      target &&
      current &&
      at > current.from &&
      at <= current.from + 1 + current.rawLabel.length &&
      current.referenceLabel === target.referenceLabel &&
      ["]", "][]"].includes(current.markdown.slice(current.rawLabel.length + 1))
    ) {
      const from = current.from + 1 + current.rawLabel.length;
      references.set(from, {
        from,
        to: current.to,
        insert: Text.of(`][${target.referenceLabel}]`.split("\n")),
      });
    }
    const restore =
      value.length > 0 &&
      target &&
      restoreLink &&
      (!current ||
        at <= current.from ||
        at > current.from + 1 + current.rawLabel.length ||
        current.source !== target.source ||
        current.title !== target.title ||
        current.referenceLabel !== target.referenceLabel);
    const suffix = restore
      ? target.referenceLabel === null
        ? target.markdown.slice(target.rawLabel.length + 1)
        : `][${target.referenceLabel}]`
      : "";
    return {
      at,
      value,
      prefix: restore ? "[" : "",
      suffix,
      flags,
      literal: isLiteralBlockCaret(state, at),
      table,
      tableBreaks: table
        ? [...inserts[id]!.toString().matchAll(/\n/gu)].map(
            (match) =>
              normalizeTableCellInput(
                inserts[id]!.toString().slice(0, match.index),
              ).length,
          )
        : undefined,
    };
  });
  const base = stabilizeInsertedCodeFences(
    state,
    state.changes(
      [
        ...plans.map((plan) => ({
          from: plan.at,
          insert: Text.of((plan.prefix + plan.value + plan.suffix).split("\n")),
        })),
        ...references.values(),
      ].sort((a, b) => a.from - b.from),
    ),
  );
  const math = promoteSingleLineMath(state, base);
  const insertion = math.changes;
  const inserted = state.update({ changes: insertion, filter: false }).state;
  const spans = plans.map((plan) => {
    const start = base.mapPos(plan.at, -1) + plan.prefix.length;
    const from = math.position(start);
    return {
      from,
      to: math.position(start + plan.value.length, -1),
      flags: plan.flags,
      skip: plan.value.length === 0 || plan.literal,
      allowCode: true,
      tableInput: plan.table,
      tableBreaks: plan.tableBreaks,
    };
  });
  const rendered = styleInsertedRanges(inserted, spans);
  if (!rendered.formatted && spans.some((span) => !span.skip)) return null;
  return {
    changes: insertion.compose(rendered.changes),
    selection: rendered.selection,
    effects: [
      ...(plans.some((plan) => plan.literal)
        ? [recordLiteralSelection.of()]
        : []),
      setTypingStyles.of(
        rendered.intents.map((intent, id) => ({
          at: intent.at,
          flags: contexts[id]!.flags,
          allowCode: true,
          skip: plans[id]!.literal,
        })),
      ),
    ],
  };
}

function createMultilineSelectionInput(
  state: EditorState,
  inserts: readonly Text[],
): TransactionSpec | null {
  const lines = inserts.map((insert) => insert.toString().split("\n"));
  const selected = state.selection.ranges.some((range) => !range.empty);
  const structural = state.selection.ranges.map(
    (range) =>
      isLiteralBlockCaret(state, range.from) ||
      isTableBlockCaret(state, range.from),
  );
  if (
    selected &&
    state.selection.ranges.every(
      (range) =>
        isLiteralBlockCaret(state, range.from) ||
        isTableBlockCaret(state, range.from),
    )
  ) {
    const single = selected
      ? createSelectionInputTransaction(
          state,
          inserts.map(() => Text.empty),
          "cut",
        )
      : { selection: state.selection };
    if (!single) return null;
    const removed = state.update({ ...single, filter: false });
    const insertion = insertLiteralAtCarets(
      removed.state,
      inserts,
      inputContexts(state),
    );
    if (!insertion?.changes) return null;
    const result = removed.state.update({ ...insertion, filter: false });
    return {
      changes: removed.changes.compose(result.changes),
      selection: result.newSelection,
      effects: result.effects,
      annotations: isolateHistory.of("full"),
      scrollIntoView: true,
      userEvent: "input.selection",
    };
  }
  const paragraphIds = new Set(
    lines.flatMap((value, id) =>
      !structural[id] && value.length > 1 ? [id] : [],
    ),
  );
  if (
    !selected &&
    (structural.every(Boolean) ||
      (paragraphIds.size &&
        !createParagraphBreakTransaction(state, true, {
          only: paragraphIds,
          continueContainers: true,
        })))
  )
    return null;
  const contexts = inputContexts(state);
  const firstLines = lines.map((value) => Text.of([value[0]!]));
  const first = selected
    ? createSelectionInputTransaction(state, firstLines, "type")
    : insertLiteralAtCarets(state, firstLines, contexts);
  if (!first) return null;
  let step = state.update({ ...first, filter: false });
  let current = step.state;
  let changes = step.changes;
  const count = Math.max(...lines.map((value) => value.length));
  for (let line = 1; line < count; line++) {
    const parkedStyles = current.selection.ranges.map((range) =>
      caretStyleFlags(current, range.head),
    );
    const active = new Set(
      lines.flatMap((value, id) => (line < value.length ? [id] : [])),
    );
    const proseActive = new Set([...active].filter((id) => !structural[id]));
    if (proseActive.size) {
      const paragraph = createParagraphBreakTransaction(current, true, {
        only: proseActive,
        continueContainers: true,
      });
      if (!paragraph) return null;
      step = current.update({ ...paragraph, filter: false });
      changes = changes.compose(step.changes);
      current = step.state;
    }
    if (current.selection.ranges.length !== lines.length) return null;
    const values = lines.map((value, id) =>
      Text.of(
        structural[id] && active.has(id)
          ? ["", value[line]!]
          : [value[line] ?? ""],
      ),
    );
    const perLine = contexts.map((context, id) => ({
      ...context,
      flags: active.has(id)
        ? values[id]!.length || structural[id]
          ? context.flags
          : 0
        : parkedStyles[id]!,
    }));
    const insertion = insertLiteralAtCarets(current, values, perLine);
    if (!insertion) return null;
    step = current.update({ ...insertion, filter: false });
    changes = changes.compose(step.changes);
    current = step.state;
  }
  return {
    changes,
    selection: current.selection,
    effects: step.effects,
    annotations: isolateHistory.of("full"),
    scrollIntoView: true,
    userEvent: "input.selection",
  };
}

export function createSelectionInputTransaction(
  state: EditorState,
  inserts: readonly Text[],
  kind: "type" | "paste" | "cut",
  retainEmptyContext = false,
): TransactionSpec | null {
  const ranges = state.selection.ranges;
  const composing = state.field(typingStyleState, false);
  const selected = ranges.flatMap((range, id) => (range.empty ? [] : [id]));
  if (
    state.readOnly ||
    composing?.composing ||
    composing?.ending ||
    inserts.length !== ranges.length
  )
    return null;
  const multiline =
    kind === "type" && inserts.some((insert) => insert.lines > 1);
  const blockPaste = inserts.map(
    (insert) =>
      kind === "paste" &&
      (insert.lines > 1 ||
        markdownLanguage.parser.parse(insert.toString().slice(0, 4096)).topNode
          .firstChild?.name !== "Paragraph"),
  );
  const pasteCarets = new Set(
    kind === "paste"
      ? ranges.flatMap((range, id) =>
          range.empty &&
          blockPaste[id] &&
          !isLiteralBlockCaret(state, range.head) &&
          !isTableBlockCaret(state, range.head) &&
          prosePasteContext(state, range.head, -1)
            ? [id]
            : [],
        )
      : [],
  );
  if (
    !selected.length &&
    (inserts.some((insert) => insert.lines > 1) ||
      ranges.some((range) => literalBlockAt(state, range.head)?.leading)) &&
    ranges.every((range) => isLiteralBlockCaret(state, range.head)) &&
    ranges.some((range) => {
      const block = literalBlockAt(state, range.head);
      return block?.continuation || block?.singleLineMath;
    })
  ) {
    const insertion = insertLiteralAtCarets(
      state,
      inserts,
      inputContexts(state),
    );
    return insertion
      ? {
          ...insertion,
          annotations: isolateHistory.of("full"),
          scrollIntoView: true,
          userEvent: "input.selection",
        }
      : null;
  }
  if (!selected.length && !multiline && !pasteCarets.size) return null;
  if (multiline) return createMultilineSelectionInput(state, inserts);
  const endpoints = selected.length
    ? state.update({
        selection: EditorSelection.create(
          selected.map((id) => ranges[id]!),
          Math.max(0, selected.indexOf(state.selection.mainIndex)),
        ),
        filter: false,
      }).state
    : state;
  const parkedIds = ranges.flatMap((range, id) => (range.empty ? [id] : []));
  const built = selected.length
    ? createSelectionEditWithPositions(
        endpoints,
        "delete",
        kind === "type" ? "input" : kind === "paste",
        parkedIds.map((id) => ranges[id]!.head),
      )
    : {
        transaction: { selection: state.selection },
        parked: ranges.map((range) => range.head),
      };
  if (!built) return null;
  const removal = built.transaction;
  const deleted = endpoints.update({ ...removal, filter: false });
  const carets = ranges.map((range, id) =>
    range.empty
      ? EditorSelection.cursor(built.parked[parkedIds.indexOf(id)]!)
      : deleted.newSelection.ranges[selected.indexOf(id)]!,
  );
  const selection = EditorSelection.create(carets, state.selection.mainIndex);
  if (selection.ranges.length !== ranges.length) {
    // Distinct source carets can meet when a delimiter is rewritten. Apply the
    // original lanes together, as source editing does, rather than lose inputs.
    let id = 0;
    const original = state.changeByRange((range) => {
      const insert = inserts[id++]!;
      return {
        changes: { from: range.from, to: range.to, insert },
        range: EditorSelection.cursor(range.from + insert.length),
      };
    });
    return {
      ...original,
      scrollIntoView: true,
      annotations: isolateHistory.of("full"),
      userEvent:
        kind === "cut"
          ? "delete.cut.selection"
          : kind === "paste"
            ? "input.paste.selection"
            : "input.type.source-selection",
    };
  }
  let clean = deleted.state.update({ selection, filter: false }).state;
  let preparation = clean.changes([]);
  if (kind === "cut")
    return {
      ...removal,
      selection,
      userEvent: "delete.cut.selection",
    };
  if (kind === "paste") {
    if (pasteCarets.size) {
      const splitCarets = new Set(
        [...pasteCarets].filter((id) => {
          const at = clean.selection.ranges[id]!.head;
          const context = prosePasteContext(clean, at, -1);
          return (
            context && (context.body !== at || clean.doc.lineAt(at).to !== at)
          );
        }),
      );
      if (splitCarets.size) {
        const split = createParagraphBreakTransaction(clean, true, {
          only: splitCarets,
        });
        if (!split?.changes) return null;
        const divided = clean.update({ ...split, filter: false });
        const separators = divided.state.changes(
          [...splitCarets].map((id) => ({
            from: divided.newSelection.ranges[id]!.head - 2,
            to: divided.newSelection.ranges[id]!.head,
            insert: inlineStyleBoundary,
          })),
        );
        clean = divided.state.update({
          changes: separators,
          selection: EditorSelection.create(
            divided.newSelection.ranges.map((range, id) =>
              EditorSelection.cursor(
                separators.mapPos(
                  range.head - (splitCarets.has(id) ? 2 : 0),
                  -1,
                ),
              ),
            ),
            state.selection.mainIndex,
          ),
          filter: false,
        }).state;
        preparation = divided.changes.compose(separators);
      }
    }
    if (ranges.every((range) => isLiteralBlockCaret(state, range.from))) {
      const raw = insertLiteralAtCarets(clean, inserts, inputContexts(state));
      if (!raw?.changes) return null;
      const result = clean.update({ ...raw, filter: false });
      return {
        changes: deleted.changes.compose(result.changes),
        selection: result.newSelection,
        effects: result.effects,
        annotations: isolateHistory.of("full"),
        scrollIntoView: true,
        userEvent: "input.paste.selection",
      };
    }
    if (
      clean.selection.ranges.some((range) => {
        if (!isTableBlockCaret(clean, range.head)) return false;
        const line = clean.doc.lineAt(range.head);
        return !parseTableRow(line.text).some(
          (cell) =>
            range.head >= line.from + cell.from &&
            range.head <= line.from + cell.to,
        );
      })
    )
      return null;
    const pasteOffsets: number[] = [];
    const base = stabilizeInsertedCodeFences(
      clean,
      clean.changes(
        clean.selection.ranges.map((range, id) => {
          const value = inserts[id]!.toString();
          if (isLiteralBlockCaret(clean, range.head)) {
            const literal = literalInputText(clean, range.head, value);
            pasteOffsets.push(literal.length);
            return { from: range.head, insert: Text.of(literal.split("\n")) };
          }
          const line = clean.doc.lineAt(range.head);
          const left = clean.doc.sliceString(line.from, range.head);
          const right = clean.doc.sliceString(range.head, line.to);
          if (isTableBlockCaret(clean, range.head)) {
            const cells = parseTableRow(line.text);
            const cell = cells.find(
              (item) =>
                range.head >= line.from + item.from &&
                range.head <= line.from + item.to,
            );
            if (!cell) return { from: range.head, insert: "" };
            const before = clean.doc.sliceString(
              line.from + cell.from,
              range.head,
            );
            const after = clean.doc.sliceString(
              range.head,
              line.from + cell.to,
            );
            const prefix = before.trim() ? inlineStyleBoundary : "";
            const suffix = after.trim() ? inlineStyleBoundary : "";
            const value = normalizeTableCellInput(inserts[id]!.toString());
            pasteOffsets.push(prefix.length + value.length);
            return {
              from: range.head,
              insert: Text.of([prefix + value + suffix]),
            };
          }
          const block = blockPaste[id]!;
          const nested = block
            ? containerBlockPaste(clean, state, id, range.head, value)
            : null;
          if (nested) {
            pasteOffsets.push(nested.caret);
            return {
              from: range.head,
              to:
                range.head +
                (right.startsWith(inlineStyleBoundary)
                  ? inlineStyleBoundary.length
                  : 0),
              insert: Text.of(nested.text.split("\n")),
            };
          }
          const oldPrefix =
            /^(?:[ \t]*>[ \t]?)*[ \t]*(?:(?:[-+*]|\d+[.)])[ \t]+(?:\[[ xX]\][ \t]+)?)?/u.exec(
              state.doc.lineAt(ranges[id]!.from).text,
            )?.[0] ?? "";
          const nextPrefix = nextMarkdownContainerPrefix(oldPrefix) ?? "";
          const prefix = left.trim()
            ? block
              ? "\n\n"
              : inlineStyleBoundary
            : "";
          const suffix =
            right.trim() && (block || !right.startsWith(inlineStyleBoundary))
              ? block
                ? "\n\n" + nextPrefix
                : inlineStyleBoundary
              : "";
          pasteOffsets.push(prefix.length + value.length);
          return {
            from: range.head,
            to:
              range.head +
              (block && right.startsWith(inlineStyleBoundary)
                ? inlineStyleBoundary.length
                : 0),
            insert: Text.of((prefix + value + suffix).split("\n")),
          };
        }),
      ),
    );
    const math = promoteSingleLineMath(clean, base);
    const changes = math.changes;
    return {
      changes: deleted.changes.compose(preparation).compose(changes),
      effects: clean.selection.ranges.some((range) =>
        isLiteralBlockCaret(clean, range.head),
      )
        ? recordLiteralSelection.of()
        : [],
      selection: EditorSelection.create(
        clean.selection.ranges.map((range, id) =>
          EditorSelection.cursor(
            math.position(base.mapPos(range.head, -1) + pasteOffsets[id]!),
          ),
        ),
        state.selection.mainIndex,
      ),
      annotations: isolateHistory.of("full"),
      scrollIntoView: true,
      userEvent: "input.paste.selection",
    };
  }
  // Visible heading text can be entirely selected without selecting its marks.
  // Balanced removal leaves no fragment to carry that heading's level.
  let headingParseIncomplete = false;
  const headings = clean.changes(
    ranges.flatMap((range, id) => {
      const original = range.empty ? null : headingAt(state, range.from);
      if (
        !original ||
        (original.name.startsWith("ATX") &&
          range.from <= (original.firstChild?.to ?? original.from))
      )
        return [];
      const at = clean.selection.ranges[id]!.head;
      if (!ensureSyntaxTree(clean, Math.min(clean.doc.length, at + 1), 50)) {
        headingParseIncomplete = true;
        return [];
      }
      if (headingAt(clean, at)) return [];
      return [
        {
          from: clean.selection.ranges[id]!.head,
          insert: "#".repeat(Number(original.name.slice(-1))) + " ",
        },
      ];
    }),
  );
  if (headingParseIncomplete) return null;
  const restored = clean.update({
    changes: headings,
    selection: EditorSelection.create(
      clean.selection.ranges.map((range) =>
        EditorSelection.cursor(headings.mapPos(range.head, 1)),
      ),
      clean.selection.mainIndex,
    ),
    filter: false,
  }).state;
  const insertion = insertLiteralAtCarets(
    restored,
    inserts,
    inputContexts(state),
    retainEmptyContext,
  );
  if (!insertion) return null;
  const rendered = restored.update({ ...insertion, filter: false });
  return {
    changes: deleted.changes.compose(headings).compose(rendered.changes),
    selection: rendered.newSelection,
    effects: insertion.effects,
    annotations: isolateHistory.of("full"),
    scrollIntoView: true,
    userEvent: "input.selection",
  };
}

// This runs before the typing-intent filter. Its distinct input event prevents
// the same insertion from being formatted a second time.
export const selectionInput = Prec.lowest(
  EditorState.transactionFilter.of((transaction) => {
    const state = transaction.startState;
    const composing = state.field(typingStyleState, false);
    if (
      !transaction.docChanged ||
      composing?.composing ||
      composing?.ending ||
      transaction.isUserEvent("input.type.compose") ||
      transaction.isUserEvent("input.type.source-selection") ||
      transaction.isUserEvent("input.paste.selection") ||
      transaction.isUserEvent("delete.cut.selection")
    )
      return transaction;
    const kind = transaction.isUserEvent("input.type")
      ? "type"
      : transaction.isUserEvent("input.paste")
        ? "paste"
        : transaction.isUserEvent("delete.cut")
          ? "cut"
          : null;
    if (!kind) return transaction;
    const edits: { from: number; to: number; insert: Text }[] = [];
    transaction.changes.iterChanges((from, to, _newFrom, _newTo, insert) =>
      edits.push({ from, to, insert }),
    );
    if (
      edits.length !== state.selection.ranges.length ||
      edits.some(
        (edit, id) =>
          edit.from !== state.selection.ranges[id]!.from ||
          edit.to !== state.selection.ranges[id]!.to,
      )
    )
      return transaction;
    const spec = createSelectionInputTransaction(
      state,
      edits.map((edit) => edit.insert),
      kind,
    );
    return spec
      ? state.update({
          ...spec,
          selection:
            spec.userEvent === "input.type.source-selection"
              ? transaction.newSelection
              : spec.selection,
          effects: [
            ...transaction.effects,
            ...(spec.effects ? [spec.effects].flat() : []),
          ],
          annotations: [
            isolateHistory.of("full"),
            Transaction.addToHistory.of(
              transaction.annotation(Transaction.addToHistory) ?? true,
            ),
          ],
          filter: false,
        })
      : transaction;
  }),
);
