import { undo } from "@codemirror/commands";
import {
  EditorSelection,
  Text,
  Transaction,
  type EditorState,
  type TransactionSpec,
} from "@codemirror/state";
import { keymap, type EditorView } from "@codemirror/view";
import {
  collectMarkdownExtensionRanges,
  defaultMarkdownProfile,
} from "@mdeditor/markdown";
import { marked } from "marked";
import { describe, expect, it } from "vitest";
import { createSourceEditorState } from "./source-editor.js";
import { createSelectionInputTransaction } from "./selection-input.js";
import { createSelectionEditTransaction } from "./block-editing.js";
import { typingStyleComposition } from "./typing-style.js";

function selected(text: string, reverse = false, mixed = false) {
  const a = text.indexOf("CD"),
    b = text.indexOf("GH");
  const ranges = [EditorSelection.range(reverse ? b : a, reverse ? a : b)];
  if (mixed)
    ranges.push(EditorSelection.range(text.indexOf("KL"), text.indexOf("OP")));
  return createSourceEditorState({ text, mode: "hybrid" }).update({
    selection: EditorSelection.create(ranges, ranges.length - 1),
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
function restore(initial: EditorState, next: EditorState) {
  expect(
    undo({
      state: next,
      dispatch(tx) {
        next = tx.state;
      },
    }),
  ).toBe(true);
  expect(next.doc.toString()).toBe(initial.doc.toString());
  expect(next.selection.eq(initial.selection)).toBe(true);
}
function replace(initial: EditorState, value: string, kind = "type") {
  return initial.update({
    ...initial.replaceSelection(value),
    annotations: Transaction.userEvent.of(`input.${kind}`),
  }).state;
}
const prose = "\n\n**IJKL**\n\n*MNOP*";
describe("literal block selection editing", () => {
  for (const math of [false, true]) {
    const open = math ? "$$" : "```js",
      close = math ? "$$" : "```";
    const raw = `${open}\nABCD\nEFGH\n${close}`;
    it.each(["Backspace", "Delete", "Enter", "ShiftEnter"])(
      `edits a selected ${math ? "formula" : "code"} body through real key bindings: %s`,
      (key) => {
        for (const reverse of [false, true]) {
          const initial = selected(raw, reverse);
          const next = press(initial, key);
          const body = key.includes("Enter")
            ? `AB\n${math ? "" : "\t"}GH`
            : "ABGH";
          expect(next.doc.toString()).toBe(`${open}\n${body}\n${close}`);
          expect(next.selection.main.head).toBe(
            open.length + 1 + (key.includes("Enter") ? (math ? 3 : 4) : 2),
          );
          restore(initial, next);
        }
      },
    );
    it.each(["Backspace", "Enter", "ShiftEnter"])(
      `balances prose beside an independent ${math ? "formula" : "code"} selection: %s`,
      (key) => {
        const initial = selected(raw + prose, true, true);
        const next = press(initial, key);
        const breaking = key.includes("Enter");
        expect(next.doc.toString()).toBe(
          `${open}\nAB${breaking ? (math ? "\n" : "\n\t") : ""}GH\n${close}\n\n**IJ**${breaking ? (key === "Enter" ? "\n\n" : "\n") : "<!---->"}*OP*`,
        );
        expect(next.selection.ranges).toHaveLength(2);
        expect(next.selection.mainIndex).toBe(1);
        restore(initial, next);
      },
    );
    it(`routes multiline replacement through the input filter, preserving ${math ? "formula" : "code"} and prose contexts`, () => {
      const initial = selected(raw + prose, false, true);
      const next = replace(initial, "X\nY");
      const expected = `${open}\nABX\nYGH\n${close}\n\n**IJX**\n\n**Y**<!---->*OP*`;
      expect(next.doc.toString()).toBe(expected);
      expect(next.selection.ranges).toHaveLength(2);
      const later = replace(next, "Q");
      expect(later.doc.toString()).toBe(
        expected.replace("YGH", "YQGH").replace("**Y**", "**YQ**"),
      );
      restore(initial, next);
      if (math)
        expect(
          collectMarkdownExtensionRanges(expected, defaultMarkdownProfile).find(
            (range) => range.kind === "block-math",
          )?.content,
        ).toBe("ABX\nYGH");
      else
        expect(marked.parse(expected, { async: false })).toContain(
          '<code class="language-js">ABX\nYGH\n</code>',
        );
    });
  }
  it.each(["type", "paste"])(
    "grows both code fences for a selected multiline %s and restores source/selection in one undo",
    (kind) => {
      const initial = selected("```js\nABCD\nEFGH\n```", true);
      const next = replace(initial, "\n```\n", kind);
      expect(next.doc.toString()).toBe("````js\nAB\n```\nGH\n````");
      expect(marked.parse(next.doc.toString(), { async: false })).toContain(
        "AB\n```\nGH\n</code>",
      );
      expect(next.selection.main.head).toBe(next.doc.toString().indexOf("GH"));
      restore(initial, next);
    },
  );
  it.each(["`", "~"])(
    "deletion cannot turn retained %s runs into a premature closer",
    (mark) => {
      const fence = mark.repeat(3);
      const text = `${fence}js\n${fence}CD\nEFGH\nkeep\n${fence}`;
      const initial = createSourceEditorState({ text, mode: "hybrid" }).update({
        selection: EditorSelection.range(
          text.indexOf("CD"),
          text.indexOf("GH") + 2,
        ),
      }).state;
      const next = press(initial, "Backspace");
      expect(next.doc.toString()).toBe(
        `${mark.repeat(4)}js\n${fence}\nkeep\n${mark.repeat(4)}`,
      );
      expect(marked.parse(next.doc.toString(), { async: false })).toContain(
        `${fence}\nkeep\n</code>`,
      );
      restore(initial, next);
    },
  );
  it("maps a parked caret between two raw selections when replacing different payload lengths", () => {
    const text = "```txt\nABCD\nMIDDLE\nEFGH\n```";
    const initial = createSourceEditorState({ text, mode: "hybrid" }).update({
      selection: EditorSelection.create(
        [
          EditorSelection.range(text.indexOf("CD"), text.indexOf("CD") + 2),
          EditorSelection.cursor(text.indexOf("MIDDLE") + 3),
          EditorSelection.range(text.indexOf("EF"), text.indexOf("GH")),
        ],
        1,
      ),
    }).state;
    const spec = createSelectionInputTransaction(
      initial,
      [Text.of(["X", "Y"]), Text.of(["Q"]), Text.of(["Z"])],
      "type",
    );
    expect(spec).not.toBeNull();
    const next = initial.update(spec!).state;
    expect(next.doc.toString()).toBe("```txt\nABX\nY\nMIDQDLE\nZGH\n```");
    expect(next.selection.main.head).toBe(
      next.doc.toString().indexOf("MIDQ") + 4,
    );
    restore(initial, next);
  });
  it.each(["Backspace", "Delete", "Enter", "ShiftEnter"])(
    "combines a raw selection and an empty prose caret: %s",
    (key) => {
      const text = "```txt\nABCD\nEFGH\n```\n\n**IJKL**";
      const initial = selected(text).update({
        selection: EditorSelection.create(
          [
            selected(text).selection.main,
            EditorSelection.cursor(text.indexOf("KL")),
          ],
          1,
        ),
      }).state;
      const next = press(initial, key);
      const expected =
        key === "Backspace"
          ? "```txt\nABGH\n```\n\n**IKL**"
          : key === "Delete"
            ? "```txt\nABGH\n```\n\n**IJL**"
            : key === "Enter"
              ? "```txt\nAB\nGH\n```\n\n**IJ**\n\n**KL**"
              : "```txt\nAB\nGH\n```\n\n**IJ\nKL**";
      expect(next.doc.toString()).toBe(expected);
      expect(next.selection.mainIndex).toBe(1);
      restore(initial, next);
    },
  );
  it("balances a code selection and a linked table selection together", () => {
    const text =
      "```txt\nABCD\nEFGH\n```\n\n| H |\n| --- |\n| [**IJKL**](target.md) |";
    const initial = selected(text).update({
      selection: EditorSelection.create(
        [
          selected(text).selection.main,
          EditorSelection.range(text.indexOf("KL"), text.indexOf("KL") + 2),
        ],
        1,
      ),
    }).state;
    const next = replace(initial, "X\nY");
    expect(next.doc.toString()).toBe(
      "```txt\nABX\nYGH\n```\n\n| H |\n| --- |\n| [**IJX<br>Y**](target.md) |",
    );
    const later = replace(next, "Q");
    expect(later.doc.toString()).toContain("YQGH");
    expect(later.doc.toString()).toContain("IJX<br>YQ**");
    restore(initial, next);
  });
  it("retains an empty raw body so the next input cannot overwrite its closing fence", () => {
    const text = "```txt\nCDGH\n```";
    const initial = createSourceEditorState({ text, mode: "hybrid" }).update({
      selection: EditorSelection.range(
        text.indexOf("CD"),
        text.indexOf("GH") + 2,
      ),
    }).state;
    const next = replace(initial, "X\nY");
    expect(next.doc.toString()).toBe("```txt\nX\nY\n```");
    expect(replace(next, "Q").doc.toString()).toBe("```txt\nX\nYQ\n```");
    restore(initial, next);
  });
  it("replaces a whole math body through an empty intermediate body", () => {
    const text = "$$\nCDGH\n$$";
    const initial = createSourceEditorState({ text, mode: "hybrid" }).update({
      selection: EditorSelection.range(3, 7),
    }).state;
    const next = replace(initial, "X\nY");
    expect(next.doc.toString()).toBe("$$\nX\nY\n$$");
    expect(replace(next, "Q").doc.toString()).toBe("$$\nX\nYQ\n$$");
    restore(initial, next);
  });
  it("preserves opening indentation, language metadata, and a longer existing closing fence", () => {
    const text = "  ~~~~javascript extra\nABCD\nEFGH\n  ~~~~~~";
    const initial = selected(text);
    const next = replace(initial, "\n~~~~\n", "paste");
    expect(next.doc.toString()).toBe(
      "  ~~~~~javascript extra\nAB\n~~~~\nGH\n  ~~~~~~",
    );
    expect(marked.parse(next.doc.toString(), { async: false })).toContain(
      "AB\n~~~~\nGH\n</code>",
    );
    restore(initial, next);
  });
  it("does not intercept composition, readonly states, or fence metadata", () => {
    const initial = selected("```txt\nABCD\nEFGH\n```");
    const composing = initial.update({
      effects: typingStyleComposition.of(true),
    }).state;
    expect(
      createSelectionInputTransaction(composing, [Text.of(["X"])], "type"),
    ).toBeNull();
    const readonly = createSourceEditorState({
      text: initial.doc.toString(),
      mode: "hybrid",
      readOnly: true,
    }).update({ selection: initial.selection }).state;
    expect(createSelectionEditTransaction(readonly, "delete")).toBeNull();
    const metadata = initial.update({
      selection: EditorSelection.range(3, 6),
    }).state;
    expect(
      createSelectionInputTransaction(metadata, [Text.of(["X", "Y"])], "type"),
    ).toBeNull();
  });
});
