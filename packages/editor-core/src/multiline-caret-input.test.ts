import { undo } from "@codemirror/commands";
import {
  EditorSelection,
  Text,
  type EditorState,
  type Transaction,
} from "@codemirror/state";
import { marked } from "marked";
import { describe, expect, it } from "vitest";
import { createSourceEditorState } from "./source-editor.js";
import { createSelectionInputTransaction } from "./selection-input.js";
import { setTypingStyles, typingStyleComposition } from "./typing-style.js";

const html = (source: string) =>
  marked
    .parse(source, { async: false })
    .replaceAll(/<!---->/gu, "")
    .trim();
const at = (text: string, caret: number) =>
  createSourceEditorState({ text, mode: "hybrid" }).update({
    selection: { anchor: caret },
  }).state;
const type = (state: EditorState, value: string) =>
  state.update({
    ...state.replaceSelection(Text.of(value.split("\n"))),
    userEvent: "input.type",
  }).state;

describe("multiline literal input at carets", () => {
  it("continues bold across paragraphs without selecting existing text", () => {
    const next = type(at("**ABCD**", 4), "X*\nY");
    expect(html(next.doc.toString())).toBe(
      "<p><strong>ABX*</strong></p>\n<p><strong>YCD</strong></p>",
    );
  });

  it("continues a link target and title across paragraphs", () => {
    const next = type(at('[ABCD](one.md "title")', 3), "X\nY");
    expect(html(next.doc.toString())).toBe(
      '<p><a href="one.md" title="title">ABX</a></p>\n<p><a href="one.md" title="title">YCD</a></p>',
    );
  });

  it("keeps inserted Markdown-looking punctuation literal", () => {
    const next = type(at("ABCD", 2), "*X\n# Y");
    expect(html(next.doc.toString())).toBe("<p>AB*X</p>\n<p># YCD</p>");
  });

  for (const edge of ["before", "after"] as const) {
    it(`does not inherit a link from a caret ${edge} its outer boundary`, () => {
      const text = '[ABCD](one.md "title")';
      const next = type(at(text, edge === "before" ? 0 : text.length), "X\nY");
      expect(html(next.doc.toString())).toBe(
        edge === "before"
          ? '<p>X</p>\n<p>Y<a href="one.md" title="title">ABCD</a></p>'
          : '<p><a href="one.md" title="title">ABCD</a>X</p>\n<p>Y</p>',
      );
    });
  }

  for (const [mark, tag] of [
    ["**", "strong"],
    ["*", "em"],
    ["~~", "del"],
    ["`", "code"],
  ] as const) {
    it(`continues ${tag} into a second paragraph and subsequent typing`, () => {
      const text = `${mark}ABCD${mark}`;
      const next = type(at(text, mark.length + 2), "X*\nY`");
      const continued = type(next, "Z");
      expect(html(continued.doc.toString())).toBe(
        `<p><${tag}>ABX*</${tag}></p>\n<p><${tag}>Y\`ZCD</${tag}></p>`,
      );
    });
  }

  for (const prefix of ["- ", "3. ", "- [x] ", "> ", "> 3. "]) {
    it(`continues the container ${prefix}`, () => {
      const next = type(at(`${prefix}**ABCD**`, prefix.length + 4), "X\nY");
      const expectedPrefix =
        prefix === "> "
          ? ">\n> "
          : prefix.replace("3.", "4.").replace("[x]", "[ ]");
      expect(next.doc.toString()).toBe(
        `${prefix}**ABX**\n${expectedPrefix}**YCD**`,
      );
    });
  }

  for (const text of ["## **ABCD**", "**ABCD**\n---"]) {
    it(`retains only the first paragraph's heading level in ${text}`, () => {
      const next = type(at(text, text.indexOf("CD")), "X\nY");
      expect(html(next.doc.toString())).toBe(
        "<h2><strong>ABX</strong></h2>\n<p><strong>YCD</strong></p>",
      );
    });
  }

  it("starts literal paragraphs in an empty document", () => {
    const next = type(at("", 0), "*X\n# Y🙂");
    expect(html(next.doc.toString())).toBe("<p>*X</p>\n<p># Y🙂</p>");
  });

  it("retains an empty caret's pending style before any text exists", () => {
    const state = at("", 0).update({
      effects: setTypingStyles.of([{ at: 0, flags: 1 }]),
    }).state;
    const next = type(state, "X\nY");
    expect(html(type(next, "Z").doc.toString())).toBe(
      "<p><strong>X</strong></p>\n<p><strong>YZ</strong></p>",
    );
  });

  it("ends inherited link and style intent on a trailing blank paragraph", () => {
    const state = at('[**ABCD**](one.md "title")', 5);
    const next = type(state, "X\n");
    expect(html(type(next, "Z").doc.toString())).toBe(
      '<p><a href="one.md" title="title"><strong>ABX</strong></a></p>\n<p>Z<a href="one.md" title="title"><strong>CD</strong></a></p>',
    );
  });

  it("supports leading and interior empty paragraphs without empty wrappers", () => {
    const next = type(at("**ABCD**", 4), "\nX\n\nY");
    expect(next.doc.toString()).not.toContain("****");
    expect(html(next.doc.toString())).toBe(
      "<p><strong>AB</strong></p>\n<p><strong>X</strong></p>\n<p><strong>YCD</strong></p>",
    );
  });

  it("maps independent cursors in one paragraph through the same rewrite", () => {
    const state = at("**ABCD**", 4).update({
      selection: EditorSelection.create(
        [EditorSelection.cursor(3), EditorSelection.cursor(5)],
        1,
      ),
    }).state;
    const spec = createSelectionInputTransaction(
      state,
      [Text.of(["X", "Y"]), Text.of(["M", "N", "O"])],
      "type",
    );
    expect(spec).not.toBeNull();
    const next = state.update(spec!).state;
    expect(html(next.doc.toString())).toBe(
      "<p><strong>AX</strong></p>\n<p><strong>YBCM</strong></p>\n<p><strong>N</strong></p>\n<p><strong>OD</strong></p>",
    );
    expect(next.selection.mainIndex).toBe(1);
    expect(next.selection.ranges).toHaveLength(2);
  });

  it("isolates the whole insertion and later typing into two undo steps", () => {
    const initial = at('[**ABCD**](one.md "title")', 5);
    let state = type(type(initial, "X\nY"), "Z");
    const undoOnce = () =>
      undo({
        state,
        dispatch(transaction: Transaction) {
          state = transaction.state;
        },
      });
    expect(undoOnce()).toBe(true);
    expect(html(state.doc.toString())).not.toContain("YZ");
    expect(undoOnce()).toBe(true);
    expect(state.doc.toString()).toBe(initial.doc.toString());
    expect(state.selection.eq(initial.selection)).toBe(true);
  });

  it("continues code inside a retained link without colliding with its right fence", () => {
    const text = '[`ABCD`](one.md "title")';
    const next = type(type(at(text, text.indexOf("CD")), "X*\nY`"), "Z");
    expect(html(next.doc.toString())).toBe(
      '<p><a href="one.md" title="title"><code>ABX*</code></a></p>\n<p><a href="one.md" title="title"><code>Y`ZCD</code></a></p>',
    );
  });

  for (const label of ["[ABCD][ref]", "[ABCD][]", "[ABCD]"]) {
    it(`keeps the shared definition through caret input in ${label}`, () => {
      const definition = label === "[ABCD][ref]" ? "ref" : "ABCD";
      const text = `${label}\n\n[${definition}]: one.md "title"`;
      const next = type(at(text, 3), "X\nY");
      expect(next.doc.toString()).toContain(`[${definition}]: one.md "title"`);
      expect(html(next.doc.toString())).toBe(
        '<p><a href="one.md" title="title">ABX</a></p>\n<p><a href="one.md" title="title">YCD</a></p>',
      );
    });
  }

  it("preserves an empty parked caret's pending style while another caret adds paragraphs", () => {
    const text = "left\n\n";
    const state = at(text, 2).update({
      selection: EditorSelection.create([
        EditorSelection.cursor(2),
        EditorSelection.cursor(text.length),
      ]),
      effects: setTypingStyles.of([
        { at: 2, flags: 0 },
        { at: text.length, flags: 1 },
      ]),
    }).state;
    const spec = createSelectionInputTransaction(
      state,
      [Text.of(["X", "Y"]), Text.of([""])],
      "type",
    );
    expect(spec).not.toBeNull();
    const next = type(state.update(spec!).state, "Z");
    expect(html(next.doc.toString())).toBe(
      "<p>leX</p>\n<p>YZft</p>\n<p><strong>Z</strong></p>",
    );
  });

  it("keeps CRLF serialization and restores the caret with one undo", () => {
    let state = createSourceEditorState({
      text: "**ABCD**\r\n\r\n尾段",
      mode: "hybrid",
      lineSeparator: "\r\n",
    }).update({ selection: { anchor: 4 } }).state;
    const original = state.selection;
    state = type(state, "X\nY");
    expect(state.sliceDoc()).toBe("**ABX**\r\n\r\n**YCD**\r\n\r\n尾段");
    expect(
      undo({
        state,
        dispatch(transaction: Transaction) {
          state = transaction.state;
        },
      }),
    ).toBe(true);
    expect(state.sliceDoc()).toBe("**ABCD**\r\n\r\n尾段");
    expect(state.selection.eq(original)).toBe(true);
  });

  it("retains distinct shared reference identities even when their resolved targets match", () => {
    const text =
      '[**ABCD**][left]\n\n[EFGH][right]\n\n[left]: same.md "title"\n[right]: same.md "title"';
    const state = at(text, 4).update({
      selection: EditorSelection.range(text.indexOf("CD"), text.indexOf("GH")),
    }).state;
    const next = type(state, "X\nY");
    expect(next.doc.toString()).toContain("[**Y**][left][GH][right]");
    expect(next.doc.toString()).toContain(
      '[left]: same.md "title"\n[right]: same.md "title"',
    );
  });

  for (const [text, caret] of [
    ["```js\nABCD\n```", 9],
    ["数学 $ABCD$", 5],
    ["$$\nABCD\n$$", 5],
    ['[label](one.md "title")', 10],
    ['[label](one.md "title")', 17],
    ["中文 \\* 星号", 4],
    ["中文 &amp; 实体", 5],
    ["| A |\n| --- |\n| B |", 2],
  ] as const) {
    it(`defers raw structural/metadata input at ${caret} in ${text}`, () => {
      const state = at(text, caret);
      expect(
        createSelectionInputTransaction(state, [Text.of(["X", "Y"])], "type"),
      ).toBeNull();
      expect(type(state, "X\nY").doc.toString()).toBe(
        text.slice(0, caret) + "X\nY" + text.slice(caret),
      );
    });
  }

  it("continues indented code at a caret without dropping its structural prefix", () => {
    const state = at("    ABCD", 6);
    expect(
      createSelectionInputTransaction(state, [Text.of(["X", "Y"])], "type"),
    ).not.toBeNull();
    const next = type(state, "X\nY");
    expect(next.doc.toString()).toBe("    ABX\n    YCD");
  });

  it("preserves source mode and single-line, paste, cut, composition and read-only contracts", () => {
    const text = "**ABCD**";
    const caret = 4;
    const source = createSourceEditorState({ text, mode: "source" }).update({
      selection: { anchor: caret },
    }).state;
    expect(type(source, "X\nY").doc.toString()).toBe("**ABX\nYCD**");
    const state = at(text, caret);
    expect(
      createSelectionInputTransaction(state, [Text.of(["X", "Y"])], "cut"),
    ).toBeNull();
    expect(
      state
        .update(
          createSelectionInputTransaction(
            state,
            [Text.of(["X", "Y"])],
            "paste",
          )!,
        )
        .state.doc.toString(),
    ).toBe("**AB**\n\nX\nY\n\n**CD**");
    expect(
      createSelectionInputTransaction(state, [Text.of(["X"])], "type"),
    ).toBeNull();
    const composing = state.update({
      effects: typingStyleComposition.of(true),
    }).state;
    expect(
      createSelectionInputTransaction(composing, [Text.of(["X", "Y"])], "type"),
    ).toBeNull();
    const readOnly = createSourceEditorState({
      text,
      mode: "hybrid",
      readOnly: true,
    });
    expect(
      createSelectionInputTransaction(readOnly, [Text.of(["X", "Y"])], "type"),
    ).toBeNull();
  });
});
