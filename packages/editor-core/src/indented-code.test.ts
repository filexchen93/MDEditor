import { isolateHistory, undo } from "@codemirror/commands";
import { ensureSyntaxTree } from "@codemirror/language";
import {
  EditorSelection,
  Transaction,
  type EditorState,
  type TransactionSpec,
} from "@codemirror/state";
import { keymap, type EditorView } from "@codemirror/view";
import { expect, it } from "vitest";
import {
  indentedCodeFixture,
  indentedCodeLayouts,
} from "../../../tests/fixtures/indented-code.mjs";
import {
  createMarkdownAutoPairTransaction,
  createSourceEditorState,
} from "./source-editor.js";
import {
  isLiteralBlockCaret,
  isLiteralBlockRange,
} from "./structural-selection.js";
import { createSelectionInputTransaction } from "./selection-input.js";
import { createSelectionEditTransaction } from "./block-editing.js";
import { typingStyleComposition } from "./typing-style.js";

function initial(text: string, anchor: number, head = anchor) {
  const state = createSourceEditorState({ text, mode: "hybrid" });
  expect(ensureSyntaxTree(state, state.doc.length, 1000)).not.toBeNull();
  return state.update({ selection: EditorSelection.range(anchor, head) }).state;
}

for (const [name, prefix] of [
  ["space", "    "],
  ["tab", "\t"],
  ["quote", ">     "],
] as const) {
  it(`indented ${name} keeps a trailing empty code row literal after Enter`, () => {
    const text = `${prefix}ABCD`;
    const before = initial(text, text.length);
    const entered = press(before, "Enter");
    expect(entered.doc.toString()).toBe(`${text}\n${prefix}`);
    expect(isLiteralBlockCaret(entered, entered.selection.main.head)).toBe(
      true,
    );
    const paired = createMarkdownAutoPairTransaction(entered, "*");
    expect(paired).not.toBeNull();
    expect(paired!.state.doc.toString()).toBe(`${text}\n${prefix}*`);
    restored(entered, paired!.state);
    restored(before, entered);
  });
}
it("indented empty first row accepts literal multiline input before a CodeBlock exists", () => {
  const before = initial("    ", 4);
  const after = type(before, "**X**\nY");
  expect(after.doc.toString()).toBe("    **X**\n    Y");
  restored(before, after);
});
it("indented empty first row can be selected with the following code body", () => {
  const text = "    \n    ABCD";
  const before = initial(text, 4, text.indexOf("CD"));
  const after = type(before, "X\nY");
  expect(after.doc.toString()).toBe("    X\n    YCD");
  restored(before, after);
});
it("indented empty list code uses the grammar's item width before content exists", () => {
  const before = initial("-\n      ", 8);
  const after = type(before, "**X**\nY");
  expect(after.doc.toString()).toBe("-\n      **X**\n      Y");
  restored(before, after);
});
it("four columns cannot turn an uninterrupted paragraph continuation into code", () => {
  const before = initial("Paragraph\n    ", 14);
  expect(isLiteralBlockCaret(before, 14)).toBe(false);
});
for (const prefix of ["      ", ">       "]) {
  it(`indented ${prefix} Enter retains payload indentation exactly once`, () => {
    const text = `${prefix}ABCD`;
    const before = initial(text, text.indexOf("CD"));
    const after = press(before, "Enter");
    expect(after.doc.toString()).toBe(text.replace("CD", `\n${prefix}CD`));
    restored(before, after);
  });
}
function type(state: EditorState, value: string, kind = "type") {
  return state.update({
    ...state.replaceSelection(value),
    annotations: [
      Transaction.userEvent.of(`input.${kind}`),
      isolateHistory.of("full"),
    ],
  }).state;
}
function press(state: EditorState, key: string) {
  let next = state;
  const view = {
    state,
    composing: false,
    dispatch(transaction: Transaction | TransactionSpec) {
      next =
        transaction instanceof Transaction
          ? transaction.state
          : next.update(transaction).state;
    },
  } as unknown as EditorView;
  expect(
    state
      .facet(keymap)
      .flat()
      .filter(
        (binding) => binding.key === (key === "ShiftEnter" ? "Enter" : key),
      )
      .some((binding) =>
        key === "ShiftEnter" ? binding.shift?.(view) : binding.run?.(view),
      ),
  ).toBe(true);
  return next;
}
function restored(before: EditorState, after: EditorState) {
  let next = after;
  expect(
    undo({
      state: after,
      dispatch(transaction) {
        next = transaction.state;
      },
    }),
  ).toBe(true);
  expect(next.doc.toString()).toBe(before.doc.toString());
  expect(next.selection.eq(before.selection)).toBe(true);
}

it("indented Source input preserves the exact requested bytes", () => {
  const text = "    ABCD\n    EFGH";
  const before = createSourceEditorState({ text, mode: "source" }).update({
    selection: EditorSelection.range(text.indexOf("CD"), text.indexOf("GH")),
  }).state;
  expect(type(before, "X\nY", "paste").doc.toString()).toBe("    ABX\nYGH");
});
it("indented read-only commands do not produce editing transactions", () => {
  const text = "    ABCD\n    EFGH";
  const state = createSourceEditorState({
    text,
    mode: "hybrid",
    readOnly: true,
  }).update({
    selection: EditorSelection.range(text.indexOf("CD"), text.indexOf("GH")),
  }).state;
  expect(
    createSelectionInputTransaction(state, [state.toText("X\nY")], "paste"),
  ).toBeNull();
  expect(createSelectionEditTransaction(state, "delete")).toBeNull();
});
it("indented composition input keeps the intermediate source path", () => {
  const text = "    ABCD\n    EFGH";
  const state = initial(text, text.indexOf("CD"), text.indexOf("GH")).update({
    effects: typingStyleComposition.of(true),
  }).state;
  expect(type(state, "X\nY").doc.toString()).toBe("    ABX\nYGH");
});
it("indented empty-row grammar probes do not mutate canonical text or selection", () => {
  const state = initial("-\n      ", 8);
  const before = state.selection;
  expect(isLiteralBlockCaret(state, 8)).toBe(true);
  expect(state.doc.toString()).toBe("-\n      ");
  expect(state.selection.eq(before)).toBe(true);
});

for (const layout of indentedCodeLayouts) {
  const text = indentedCodeFixture(layout);
  const from = text.indexOf("CD"),
    to = text.indexOf("GH");
  const removed = `CD\n${layout.blank}\n${layout.continuation}\tEF`;
  it(`indented ${layout.name} recognizes code bodies and protects their prefixes`, () => {
    const state = initial(text, from, to);
    expect(isLiteralBlockRange(state, state.selection.main)).toBe(true);
    expect(isLiteralBlockCaret(state, text.indexOf("AB"))).toBe(true);
    expect(isLiteralBlockCaret(state, text.indexOf("EF") - 1)).toBe(true);
    expect(isLiteralBlockCaret(state, text.indexOf("AB") - 1)).toBe(false);
    expect(isLiteralBlockCaret(state, text.indexOf("End"))).toBe(false);
  });
  for (const reverse of [false, true]) {
    for (const kind of ["type", "paste"])
      it(`indented ${layout.name} ${kind} reverse=${reverse} preserves literal payload, continuation and independent undo`, () => {
        const before = initial(text, reverse ? to : from, reverse ? from : to);
        const expected = text.replace(
          removed,
          `中文**X**\n${layout.continuation}\tY`,
        );
        const after = type(before, "中文**X**\n\tY", kind);
        expect(after.doc.toString()).toBe(expected);
        expect(after.selection.main.head).toBe(expected.indexOf("GH"));
        const later = type(after, "Q");
        expect(later.doc.toString()).toBe(expected.replace("YGH", "YQGH"));
        restored(after, later);
        restored(before, after);
      });
    for (const key of ["Backspace", "Delete", "Enter", "ShiftEnter"])
      it(`indented ${layout.name} selected ${key} reverse=${reverse} retains code and undo`, () => {
        const before = initial(text, reverse ? to : from, reverse ? from : to);
        const replacement =
          key === "Enter" || key === "ShiftEnter"
            ? `\n${layout.continuation}`
            : "";
        const expected = text.replace(removed, replacement);
        const after = press(before, key);
        expect(after.doc.toString()).toBe(expected);
        expect(after.selection.main.head).toBe(expected.indexOf("GH"));
        restored(before, after);
      });
  }
  for (const kind of ["type", "paste"])
    it(`indented ${layout.name} caret ${kind} keeps inserted physical lines in code`, () => {
      const before = initial(text, from);
      const expected = text.replace(
        "CD",
        `X\n${layout.continuation}  > literal\n${layout.continuation}\tZCD`,
      );
      const after = type(before, "X\n  > literal\n\tZ", kind);
      expect(after.doc.toString()).toBe(expected);
      expect(after.selection.main.head).toBe(expected.indexOf("ZCD") + 1);
      restored(before, after);
    });
  for (const key of ["Enter", "ShiftEnter"])
    it(`indented ${layout.name} caret ${key} keeps its container and code indentation`, () => {
      const before = initial(text, from);
      const after = press(before, key);
      const expected = text.replace("CD", `\n${layout.continuation}CD`);
      expect(after.doc.toString()).toBe(expected);
      expect(after.selection.main.head).toBe(expected.indexOf("CD"));
      restored(before, after);
    });
  it(`indented ${layout.name} typing in a physically empty middle code row adds only required indentation`, () => {
    const at = text.indexOf("\n") + 1;
    // Locate the empty row after ABCD, independently of any introductory prose.
    const blankAt = text.indexOf("ABCD") + 5 + layout.blank.length;
    expect(blankAt).toBeGreaterThanOrEqual(at);
    const before = initial(text, blankAt);
    const expected = text.replace(
      `ABCD\n${layout.blank}\n`,
      `ABCD\n${layout.continuation}*X*\n`,
    );
    const after = type(before, "*X*");
    expect(after.doc.toString()).toBe(expected);
    restored(before, after);
  });
  for (const leftCode of [false, true])
    for (const kind of ["delete", "type"])
      it(`indented ${layout.name} cross-block ${kind} leftCode=${leftCode} retains both endpoint identities`, () => {
        const text = leftCode
          ? `${layout.intro}${layout.first}ABCD\n${layout.blank}\n${layout.outer}*EFGH*\n\nEnd`
          : `${layout.intro}${layout.proseFirst}**ABCD**\n${layout.blank}\n${layout.continuation}EFGH\n${layout.continuation}tail\n\nEnd`;
        const before = initial(text, text.indexOf("CD"), text.indexOf("GH"));
        const value = kind === "type" ? "X" : "";
        const expected = leftCode
          ? `${layout.intro}${layout.first}AB${value}\n${layout.blank}\n${layout.outer}*GH*\n\nEnd`
          : `${layout.intro}${layout.proseFirst}**AB${value}**\n${layout.blank}\n${layout.continuation}GH\n${layout.continuation}tail\n\nEnd`;
        const after =
          kind === "type" ? type(before, "X") : press(before, "Backspace");
        expect(after.doc.toString()).toBe(expected);
        restored(before, after);
      });
  it(`indented ${layout.name} preserves a right endpoint at the first code character`, () => {
    const text = `${layout.intro}${layout.proseFirst}**ABCD**\n${layout.blank}\n${layout.continuation}EFGH\n\nEnd`;
    const before = initial(text, text.indexOf("CD"), text.indexOf("EF"));
    const after = press(before, "Backspace");
    expect(after.doc.toString()).toBe(text.replace("ABCD", "AB"));
    restored(before, after);
  });
}

for (const kind of ["type", "paste"])
  it(`indented mixed code/prose ${kind} preserves both lanes and the main caret`, () => {
    const text = "    ABCD\n    EFGH\n\n**IJKL**\n\n*MNOP*";
    const before = initial(text, text.indexOf("CD"), text.indexOf("GH")).update(
      {
        selection: EditorSelection.create(
          [
            EditorSelection.range(text.indexOf("CD"), text.indexOf("GH")),
            EditorSelection.range(text.indexOf("KL"), text.indexOf("OP")),
          ],
          1,
        ),
      },
    ).state;
    const expected =
      kind === "type"
        ? "    ABX\n    YGH\n\n**IJX**\n\n**Y**<!---->*OP*"
        : "    ABX\n    YGH\n\n**IJ**\n\nX\nY\n\n*OP*";
    const after = type(before, "X\nY", kind);
    expect(after.doc.toString()).toBe(expected);
    expect(after.selection.mainIndex).toBe(1);
    const later = type(after, "Q");
    expect(later.doc.toString()).toBe(
      kind === "type"
        ? expected.replace("YGH", "YQGH").replace("**Y**", "**YQ**")
        : expected.replace("YGH", "YQGH").replace("*OP*", "Q*OP*"),
    );
    restored(after, later);
    restored(before, after);
  });
