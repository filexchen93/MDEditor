import { undo } from "@codemirror/commands";
import {
  EditorSelection,
  Text,
  Transaction,
  type EditorState,
  type TransactionSpec,
} from "@codemirror/state";
import { keymap, type EditorView } from "@codemirror/view";
import { marked } from "marked";
import { describe, expect, it } from "vitest";
import { createSourceEditorState } from "./source-editor.js";
import { createSelectionInputTransaction } from "./selection-input.js";
import { createSelectionEditTransaction } from "./block-editing.js";
import { formatSelectedTextStyle } from "./inline-formatting.js";
import { typingStyleComposition } from "./typing-style.js";

const label = '[**ABCD**](one.md "first")';
const html = (text: string) =>
  marked.parse(text, { async: false }).replaceAll("<!---->", "").trim();
function state(text: string, from = text.indexOf("CD"), to = from) {
  return createSourceEditorState({ text, mode: "hybrid" }).update({
    selection: EditorSelection.range(from, to),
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
const cases = [
  ["- ", "- "],
  ["3. ", "4. "],
  ["- [x] ", "- [ ] "],
  ["> ", ">\n> "],
  ["> > ", "> >\n> > "],
  ["> - ", "> - "],
  ["> 3. ", "> 4. "],
  ["- > ", "  >\n  > "],
  ["10. > ", "    >\n    > "],
  ["- - ", "  - "],
];
describe("nested prose editing", () => {
  it("renumbers contiguous nested siblings and preserves a parked text caret", () => {
    const text = '> 9. [**ABCD**](one.md "first")\n> 10. *EFGH*\n> 12. keep';
    const initial = state(text).update({
      selection: EditorSelection.create(
        [
          EditorSelection.cursor(text.indexOf("CD")),
          EditorSelection.cursor(text.indexOf("GH")),
        ],
        1,
      ),
    }).state;
    const spec = createSelectionInputTransaction(
      initial,
      [Text.of(["X", "Y"]), Text.empty],
      "type",
    );
    expect(spec).not.toBeNull();
    const next = initial.update(spec!).state;
    expect(next.doc.toString()).toBe(
      '> 9. [**ABX**](one.md "first")\n> 10. [**YCD**](one.md "first")\n> 11. *EFGH*\n> 12. keep',
    );
    expect(next.selection.main.head).toBe(next.doc.toString().indexOf("GH"));
    restore(initial, next);
  });
  it("multiple Enter carets number new and existing siblings without duplicates", () => {
    const text = "> 1. **ABCD**\n> 2. *EFGH*\n> 3. keep";
    const initial = state(text).update({
      selection: EditorSelection.create(
        [
          EditorSelection.cursor(text.indexOf("CD")),
          EditorSelection.cursor(text.indexOf("GH")),
        ],
        1,
      ),
    }).state;
    const next = press(initial, "Enter");
    expect(next.doc.toString()).toBe(
      "> 1. **AB**\n> 2. **CD**\n> 3. *EF*\n> 4. *GH*\n> 5. keep",
    );
    restore(initial, next);
  });
  it("formatting whole nested quote/list lines does not absorb structural markers", () => {
    const text = "- > ABCD";
    const initial = state(text, 0, text.length);
    const spec = formatSelectedTextStyle(initial, "bold");
    expect(spec).not.toBeNull();
    expect(initial.update(spec!).state.doc.toString()).toBe("- > **ABCD**");
    expect(html("- > **ABCD**")).toContain(
      "<blockquote>\n<p><strong>ABCD</strong></p>",
    );
  });
  it("nested fenced code still rejects text-style changes", () => {
    const text = "- > ```js\n  > ABCD\n  > ```";
    const initial = state(text, text.indexOf("AB"), text.indexOf("CD") + 2);
    const spec = formatSelectedTextStyle(initial, "bold");
    expect(spec?.changes).toBeUndefined();
    expect(html(text)).toContain('<code class="language-js">ABCD');
  });
  it("nested input respects composition and readonly guards", () => {
    const initial = state("> - **ABCD**", 8, 10);
    expect(
      createSelectionInputTransaction(
        initial.update({ effects: typingStyleComposition.of(true) }).state,
        [Text.of(["X", "Y"])],
        "type",
      ),
    ).toBeNull();
    const readonly = createSourceEditorState({
      text: initial.doc.toString(),
      mode: "hybrid",
      readOnly: true,
    }).update({ selection: initial.selection }).state;
    expect(
      createSelectionInputTransaction(readonly, [Text.of(["X", "Y"])], "type"),
    ).toBeNull();
  });
  it.each([
    ["- ", "  "],
    ["3. ", "   "],
    ["- [x] ", "  "],
    ["> ", "> "],
    ["> > ", "> > "],
    ["> - ", ">   "],
    ["> 3. ", ">    "],
    ["- > ", "  > "],
    ["10. > ", "    > "],
    ["- - ", "    "],
  ])(
    "Shift Enter retains the same nested container and both link halves in %s",
    (prefix, continuation) => {
      const text = prefix + label;
      const initial = state(text);
      const next = press(initial, "ShiftEnter");
      const expected = `${prefix}[**AB**](one.md "first")\n${continuation}[**CD**](one.md "first")`;
      expect(next.doc.toString()).toBe(expected);
      const output = html(expected);
      expect(output.match(/href="one.md"/gu)).toHaveLength(2);
      expect(output.match(/<li>/gu)?.length ?? 0).toBe(
        html(text).match(/<li>/gu)?.length ?? 0,
      );
      if (prefix.trimEnd().endsWith(">"))
        expect(output.match(/<p>/gu)).toHaveLength(1);
      restore(initial, next);
    },
  );
  it("empty tasks still exit through the established Markdown command", () => {
    const initial = state("- [x] ", 6);
    expect(press(initial, "Enter").doc.toString()).toBe("");
  });
  it("keeps the existing indented-code endpoint path", () => {
    const text = "    ABCD\n\n*EFGH*";
    const initial = state(text, text.indexOf("CD"), text.indexOf("GH"));
    const removal = createSelectionEditTransaction(initial, "delete");
    expect(removal).not.toBeNull();
    const next = initial.update(removal!).state;
    expect(next.doc.toString()).toBe("    AB\n\n*GH*");
    const input = createSelectionInputTransaction(
      initial,
      [Text.of(["X"])],
      "type",
    );
    expect(input).not.toBeNull();
    expect(initial.update(input!).state.doc.toString()).toBe("    ABX\n\n*GH*");
  });
  it.each(cases)(
    "Enter balances a linked label inside %s",
    (prefix, nextPrefix) => {
      const text = prefix + label;
      const initial = state(text);
      const next = press(initial, "Enter");
      const expected = `${prefix}[**AB**](one.md "first")\n${nextPrefix}[**CD**](one.md "first")`;
      expect(next.doc.toString()).toBe(expected);
      expect(html(next.doc.toString())).toBe(html(expected));
      const result = html(expected);
      expect(result.match(/href="one.md" title="first"/gu)).toHaveLength(2);
      expect(result).toContain("<strong>AB</strong>");
      expect(result).toContain("<strong>CD</strong>");
      if (prefix.trimEnd().endsWith(">"))
        expect(result.match(/<p>/gu)).toHaveLength(2);
      restore(initial, next);
    },
  );
  it.each(cases)(
    "multiline typing continues nested structure and both link halves in %s",
    (prefix, nextPrefix) => {
      const text = prefix + label;
      const initial = state(text);
      const next = initial.update({
        ...initial.replaceSelection("X\nY"),
        annotations: Transaction.userEvent.of("input.type"),
      }).state;
      const expected = `${prefix}[**ABX**](one.md "first")\n${nextPrefix}[**YCD**](one.md "first")`;
      expect(next.doc.toString()).toBe(expected);
      const typed = next.update({
        ...next.replaceSelection("Q"),
        annotations: Transaction.userEvent.of("input.type"),
      }).state;
      expect(typed.doc.toString()).toBe(expected.replace("YCD", "YQCD"));
      expect(html(expected).match(/href="one.md"/gu)).toHaveLength(2);
      restore(initial, next);
    },
  );
  it("Enter on a nested list continuation line retains item identity and the surrounding parent", () => {
    const text =
      '- Parent\n\n  3. **AB**\n     [*CDGH*](two.md "second")\n- After';
    const initial = state(text, text.indexOf("GH"));
    const next = press(initial, "Enter");
    const expected =
      '- Parent\n\n  3. **AB**\n     [*CD*](two.md "second")\n  4. [*GH*](two.md "second")\n- After';
    expect(html(text)).toContain('<ol start="3">');
    expect(next.doc.toString()).toBe(expected);
    expect(html(expected)).toContain('<ol start="3">');
    restore(initial, next);
  });
  it.each(["Backspace", "Enter", "ShiftEnter"])(
    "edits a selected range across quote-in-list paragraphs: %s",
    (key) => {
      const text =
        '- > [**ABCD**](one.md "first")\n  >\n  > [*EFGH*](two.md "second")\n\n- After';
      const initial = state(text, text.indexOf("CD"), text.indexOf("GH"));
      const next = press(initial, key);
      const join =
        key === "Backspace" ? "" : key === "Enter" ? "\n  >\n  > " : "\n  > ";
      const expected = `- > [**AB**](one.md "first")${join}[*GH*](two.md "second")\n\n- After`;
      expect(next.doc.toString()).toBe(expected);
      expect(html(expected)).toContain("<blockquote>");
      expect(html(expected)).toContain(
        '<a href="two.md" title="second"><em>GH</em></a>',
      );
      restore(initial, next);
    },
  );
  it("preserves an independent nested range and a parked text caret during multiline replacement", () => {
    const text =
      '> - [**ABCD**](one.md "first")\n\n> - [*EFGH*](two.md "second")\n\n**IJKL**';
    const initial = state(text).update({
      selection: EditorSelection.create(
        [
          EditorSelection.range(text.indexOf("CD"), text.indexOf("CD") + 2),
          EditorSelection.cursor(text.indexOf("GH")),
          EditorSelection.range(text.indexOf("KL"), text.indexOf("KL") + 2),
        ],
        1,
      ),
    }).state;
    const spec = createSelectionInputTransaction(
      initial,
      [Text.of(["X", "Y"]), Text.empty, Text.of(["Z"])],
      "type",
    );
    expect(spec).not.toBeNull();
    const next = initial.update(spec!).state;
    expect(next.doc.toString()).toBe(
      '> - [**ABX**](one.md "first")\n> - [**Y**](one.md "first")\n\n> - [*EFGH*](two.md "second")\n\n**IJZ**',
    );
    expect(next.selection.ranges).toHaveLength(3);
    expect(next.selection.main.head).toBe(next.doc.toString().indexOf("GH"));
    restore(initial, next);
  });
});
