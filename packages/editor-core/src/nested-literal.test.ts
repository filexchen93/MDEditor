import { undo } from "@codemirror/commands";
import {
  EditorSelection,
  Transaction,
  type EditorState,
  type TransactionSpec,
} from "@codemirror/state";
import { keymap, type EditorView } from "@codemirror/view";
import { marked } from "marked";
import { expect, it } from "vitest";
import {
  createMarkdownAutoPairTransaction,
  createSourceEditorState,
} from "./source-editor.js";
import { createSelectionInputTransaction } from "./selection-input.js";
import {
  isLiteralBlockCaret,
  isLiteralBlockRange,
} from "./structural-selection.js";

const containers = [
  ["> ", "> "],
  ["> > ", "> > "],
  ["- ", "  "],
  ["- > ", "  > "],
  ["> 3. ", ">    "],
  ["- - ", "    "],
  ["> - [x] ", ">   "],
] as const;
it("Markdown marker pairing leaves selected and collapsed formula body input literal", () => {
  for (const [prefix, continuation] of [
    ["", ""],
    ["- > ", "  > "],
    ["> > ", "> > "],
  ] as const) {
    const text = fixture(prefix, continuation, true),
      initial = selected(text, true);
    for (const marker of ["*", "_", "~", "`"]) {
      const paired = createMarkdownAutoPairTransaction(initial, marker)!;
      expect(paired.state.doc.toString()).toBe(
        text.slice(0, text.indexOf("CD")) +
          marker +
          text.slice(text.indexOf("GH")),
      );
      const caret = initial.update({
        selection: EditorSelection.cursor(text.indexOf("ABCD")),
      }).state;
      const inserted = createMarkdownAutoPairTransaction(caret, marker)!;
      expect(inserted.state.doc.toString()).toBe(
        text.replace("ABCD", marker + "ABCD"),
      );
    }
  }
});
it.each([
  ["", ""],
  ["- > ", "  > "],
  ["> > ", "> > "],
])(
  "formula replacement does not restore Markdown link metadata in %s",
  (prefix, continuation) => {
    const text = fixture(prefix, continuation, true).replace(
      "ABCD",
      "[ABCD](guide.md)",
    );
    const initial = selected(text, true),
      from = text.indexOf("CD"),
      to = text.indexOf("GH");
    const expected =
      text.slice(0, from) + `X\n${continuation}Y` + text.slice(to);
    const next = type(initial, "X\nY");
    expect(next.doc.toString()).toBe(expected);
    expect(next.selection.main.head).toBe(expected.indexOf("GH"));
    restored(initial, next);
  },
);
it.each([false, true])(
  "nested literal/prose paste keeps the payload's own paragraphs and later typing, math=%s",
  (math) => {
    const text = fixture("- > ", "  > ", math) + "\n\n**IJKL**\n\n*MNOP*";
    const initial = selected(text, true).update({
      selection: EditorSelection.create(
        [
          selected(text, true).selection.main,
          EditorSelection.range(text.indexOf("KL"), text.indexOf("OP")),
        ],
        1,
      ),
    }).state;
    const expected = text
      .replace("CD\n  > \tEF", "X\n  > Y")
      .replace("**IJKL**\n\n*MNOP*", "**IJ**\n\nX\nY\n\n*OP*");
    const next = type(initial, "X\nY", "paste");
    expect(next.doc.toString()).toBe(expected);
    expect(next.selection.mainIndex).toBe(1);
    expect(next.selection.ranges.map((range) => range.head)).toEqual([
      expected.indexOf("GH"),
      expected.indexOf("*OP*"),
    ]);
    const later = type(next, "Q");
    expect(later.doc.toString()).toBe(
      expected.replace("YGH", "YQGH").replace("\n\n*OP*", "\n\nQ*OP*"),
    );
    restored(next, later);
    restored(initial, next);
  },
);
function fixture(
  prefix: string,
  continuation: string,
  math = false,
  fence = "```",
) {
  return `${prefix}before\n${continuation.trimEnd()}\n${continuation}${math ? "$$" : fence + "txt"}\n${continuation}  ABCD\n${continuation}\tEFGH\n${continuation}${math ? "$$" : fence}\n${continuation.trimEnd()}\n${continuation}after\n\nEnd`;
}
for (const [prefix, continuation] of containers.filter(([prefix]) =>
  ["- > ", "> > ", "> - [x] "].includes(prefix),
))
  for (const math of [false, true]) {
    it(`balances an independent prose lane beside nested ${math ? "math" : "code"} in ${prefix}`, () => {
      const text =
        fixture(prefix, continuation, math) + "\n\n**IJKL**\n\n*MNOP*";
      const initial = selected(text, true).update({
        selection: EditorSelection.create(
          [
            selected(text, true).selection.main,
            EditorSelection.range(text.indexOf("KL"), text.indexOf("OP")),
          ],
          1,
        ),
      }).state;
      const next = type(initial, "X\nY");
      const expected = text
        .replace(`CD\n${continuation}\tEF`, `X\n${continuation}Y`)
        .replace("**IJKL**\n\n*MNOP*", "**IJX**\n\n**Y**<!---->*OP*");
      expect(next.doc.toString()).toBe(expected);
      expect(next.selection.mainIndex).toBe(1);
      expect(next.selection.ranges.map((range) => range.head)).toEqual([
        expected.indexOf("GH"),
        expected.indexOf("**Y**") + 3,
      ]);
      const later = type(next, "Q");
      expect(later.doc.toString()).toBe(
        expected.replace("YGH", "YQGH").replace("**Y**", "**YQ**"),
      );
      restored(next, later);
      restored(initial, next);
      for (const key of ["Enter", "ShiftEnter"]) {
        const broken = press(initial, key);
        expect(broken.doc.toString()).toBe(
          text
            .replace(`CD\n${continuation}\tEF`, `\n${continuation}  `)
            .replace(
              "**IJKL**\n\n*MNOP*",
              `**IJ**${key === "Enter" ? "\n\n" : "\n"}*OP*`,
            ),
        );
        expect(broken.selection.mainIndex).toBe(1);
        restored(initial, broken);
      }
    });
  }
it("keeps source mode byte-exact and read-only literal edits disabled", () => {
  const text = fixture("- > ", "  > ");
  const source = createSourceEditorState({ text, mode: "source" }).update({
    selection: selected(text).selection,
  }).state;
  expect(type(source, "X\nY", "paste").doc.toString()).toBe(
    text.replace("CD\n  > \tEF", "X\nY"),
  );
  const readOnly = createSourceEditorState({
    text,
    mode: "hybrid",
    readOnly: true,
  }).update({ selection: selected(text).selection }).state;
  expect(
    createSelectionInputTransaction(
      readOnly,
      [readOnly.toText("X\nY")],
      "paste",
    ),
  ).toBeNull();
});
function selected(text: string, reverse = false) {
  const from = text.indexOf("CD"),
    to = text.indexOf("GH");
  return createSourceEditorState({ text, mode: "hybrid" }).update({
    selection: EditorSelection.range(reverse ? to : from, reverse ? from : to),
  }).state;
}
function type(state: EditorState, value: string, kind = "type") {
  return state.update({
    ...state.replaceSelection(value),
    annotations: Transaction.userEvent.of(`input.${kind}`),
  }).state;
}
function press(initial: EditorState, key: string) {
  let next = initial;
  const view = {
    state: initial,
    composing: false,
    dispatch(tx: Transaction | TransactionSpec) {
      next = tx instanceof Transaction ? tx.state : next.update(tx).state;
    },
  } as unknown as EditorView;
  expect(
    initial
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
function restored(initial: EditorState, current: EditorState) {
  let next = current;
  expect(
    undo({
      state: current,
      dispatch(tx) {
        next = tx.state;
      },
    }),
  ).toBe(true);
  expect(next.doc.toString()).toBe(initial.doc.toString());
  expect(next.selection.eq(initial.selection)).toBe(true);
  return next;
}
for (const [prefix, continuation] of containers) {
  for (const math of [false, true]) {
    it(`identifies only nested ${math ? "math" : "code"} bodies in ${prefix}`, () => {
      const text = fixture(prefix, continuation, math),
        state = selected(text);
      expect(isLiteralBlockRange(state, state.selection.main)).toBe(true);
      expect(isLiteralBlockCaret(state, text.indexOf("AB"))).toBe(true);
      expect(isLiteralBlockCaret(state, text.indexOf("EFGH") - 1)).toBe(true);
      expect(
        isLiteralBlockCaret(
          state,
          text.indexOf("EFGH") - continuation.length - 1,
        ),
      ).toBe(false);
      expect(
        isLiteralBlockCaret(state, text.indexOf(math ? "$$" : "```")),
      ).toBe(false);
      expect(isLiteralBlockCaret(state, text.indexOf("after"))).toBe(false);
    });
    it(`replaces and deletes nested ${math ? "math" : "code"} selections in ${prefix} with exact prefixes, literal whitespace and undo`, () => {
      const text = fixture(prefix, continuation, math);
      for (const reverse of [false, true]) {
        const initial = selected(text, reverse),
          expected = text.replace(
            `CD\n${continuation}\tEF`,
            "中文**X**\n" + continuation + "\tY",
          );
        for (const kind of ["type", "paste"]) {
          const next = type(initial, "中文**X**\n\tY", kind);
          expect(next.doc.toString()).toBe(expected);
          expect(next.selection.main.head).toBe(expected.indexOf("GH"));
          const later = type(next, "Q");
          expect(later.doc.toString()).toBe(expected.replace("YGH", "YQGH"));
          restored(next, later);
          restored(initial, next);
        }
        for (const key of ["Backspace", "Delete"]) {
          const next = press(initial, key);
          expect(next.doc.toString()).toBe(
            text.replace(`CD\n${continuation}\tEF`, ""),
          );
          expect(next.selection.main.head).toBe(
            next.doc.toString().indexOf("GH"),
          );
          restored(initial, next);
        }
      }
    });
    it(`inserts a selected and collapsed line break inside nested ${math ? "math" : "code"} in ${prefix}`, () => {
      const text = fixture(prefix, continuation, math);
      for (const reverse of [false, true])
        for (const key of ["Enter", "ShiftEnter"]) {
          const initial = selected(text, reverse),
            next = press(initial, key);
          const expected = text.replace(
            `CD\n${continuation}\tEF`,
            "\n" + continuation + "  ",
          );
          expect(next.doc.toString()).toBe(expected);
          expect(next.selection.main.head).toBe(expected.indexOf("GH"));
          restored(initial, next);
        }
      const initial = selected(text).update({
        selection: EditorSelection.cursor(text.indexOf("CD")),
      }).state;
      for (const key of ["Enter", "ShiftEnter"]) {
        const broken = press(initial, key);
        expect(broken.doc.toString()).toBe(
          text.replace("CD", `\n${continuation}  CD`),
        );
        restored(initial, broken);
      }
      const next = type(initial, "X\n  > literal\n\tZ");
      expect(next.doc.toString()).toBe(
        text.replace(
          "CD",
          `X\n${continuation}  > literal\n${continuation}\tZCD`,
        ),
      );
      restored(initial, next);
    });
  }
  it(`grows nested code fences after insertion and deletion in ${prefix} without changing code text`, () => {
    for (const fence of ["```", "~~~"]) {
      const text = fixture(prefix, continuation, false, fence),
        initial = selected(text, true);
      const next = type(initial, `\n${fence}\n`, "paste");
      const expected = text
        .replace(fence + "txt", fence + fence[0] + "txt")
        .replace(
          `CD\n${continuation}\tEF`,
          `\n${continuation}${fence}\n${continuation}`,
        )
        .replace(
          `${continuation}${fence}\n${continuation.trimEnd()}\n`,
          `${continuation}${fence}${fence[0]}\n${continuation.trimEnd()}\n`,
        );
      expect(next.doc.toString()).toBe(expected);
      expect(marked.parse(expected, { async: false })).toContain(
        `  AB\n${fence}\nGH\n</code>`,
      );
      restored(initial, next);
      const join = text.replace("  ABCD", fence + "CD");
      const selectedJoin = selected(join).update({
        selection: EditorSelection.range(
          join.indexOf("CD"),
          join.indexOf("GH") + 2,
        ),
      }).state;
      const deleted = press(selectedJoin, "Backspace");
      expect(deleted.doc.toString()).toContain(
        `${continuation}${fence}${fence[0]}txt`,
      );
      expect(deleted.doc.toString()).toContain(
        `${continuation}${fence}\n${continuation}${fence}${fence[0]}`,
      );
      restored(selectedJoin, deleted);
    }
  });
}
